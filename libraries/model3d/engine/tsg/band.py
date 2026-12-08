"""A narrow surface band for TripoSG's hierarchical decoder. Upstream's band test, |sigmoid(logit)*2-1| < 1, is true for every
voxel fp16 does not round to exactly +-1 (logits within about +-8), and it is then widened by 2 more voxels: most of the
finest-level queries land far from the surface. Here a coarse voxel is refined only if its sign flips against a 6-neighbour
or its logit is within `logit` of zero (a thin part the coarse grid did not resolve), widened by `dilate` voxels.
Measured on wukong (2026-12-08): with a 64^3 first pass the mesh is identical to upstream's (max vertex gap 0) from 3.69M
decoder points instead of 9.64M.
"""
import torch
import torch.nn.functional as F


def _pad(d, lo, hi):  # F.pad order: last dim first
    p = [0, 0, 0, 0, 0, 0]; i = 2 * (2 - d); p[i] = lo; p[i + 1] = hi; return p


def install(iu, logit=2.0, dilate=1):
    def find(g, _t=None, _n=-1):
        g = g.float(); pos = g > 0
        m = g.abs() < logit
        for d in range(3):
            x = pos.narrow(d, 0, pos.shape[d] - 1) ^ pos.narrow(d, 1, pos.shape[d] - 1)
            m |= F.pad(x, _pad(d, 0, 1)) | F.pad(x, _pad(d, 1, 0))
        if dilate > 0:
            m = F.max_pool3d(m.half()[None, None], 2 * dilate + 1, 1, dilate)[0, 0] > 0
        return torch.nonzero(m)

    def expand(coords, grid_size):  # each candidate coarse voxel -> its 8 children, no second widening
        c = coords.to(torch.int16)
        off = torch.tensor([[i, j, k] for i in (0, 1) for j in (0, 1) for k in (0, 1)], dtype=torch.int16, device=c.device)
        return (c[:, None, :] * 2 + off[None]).reshape(-1, 3)

    iu.find_candidates_band = find
    iu.expand_edge_region_fast = expand
