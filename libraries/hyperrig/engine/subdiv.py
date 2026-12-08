"""Pixar-clean mesh surface processing: Loop Subdivision + Taubin Volume-Preserving Smoothing.

Pure NumPy + SciPy implementation (zero external C++/Blender dependencies):
  - `taubin_smooth(V, F, iters=6, lam=0.45, mu=-0.48)` removes AI-mesh staircasing without shrinking limbs.
  - `loop_subdivide(V, F, UV=None, levels=1)` applies exact Charles Loop (1987) subdivision rules to produce
    smooth C2 curved organic silhouettes and dense clean joint deformation loops before geodesic heat skinning.
"""
from __future__ import annotations

import numpy as np
from scipy import sparse


def _adjacency_matrix(n_verts: int, F: np.ndarray) -> sparse.csr_matrix:
    i0, i1, i2 = F[:, 0], F[:, 1], F[:, 2]
    rows = np.concatenate([i0, i1, i1, i2, i2, i0])
    cols = np.concatenate([i1, i0, i2, i1, i0, i2])
    A = sparse.coo_matrix((np.ones(len(rows), dtype=np.float64), (rows, cols)), shape=(n_verts, n_verts)).tocsr()
    A.data[:] = 1.0
    return A


def taubin_smooth(
    V: np.ndarray,
    F: np.ndarray,
    iters: int = 6,
    lam: float = 0.45,
    mu: float = -0.48,
) -> np.ndarray:
    """Volume-preserving Taubin (1995) alternating shrink/inflate Laplacian surface filter."""
    if iters <= 0 or len(F) == 0:
        return V.astype(np.float64).copy()
    n = len(V)
    A = _adjacency_matrix(n, F)
    deg = np.asarray(A.sum(axis=1)).ravel()
    inv_deg = np.where(deg > 0, 1.0 / np.maximum(deg, 1.0), 0.0)
    W = sparse.diags(inv_deg) @ A
    L = W - sparse.diags((deg > 0).astype(np.float64), format="csr")  # vertices on no face stay put (not pulled to the origin)

    P = V.astype(np.float64).copy()
    for _ in range(iters):
        P = P + lam * (L @ P)
        P = P + mu * (L @ P)
    return P


def loop_subdivide(
    V: np.ndarray,
    F: np.ndarray,
    UV: np.ndarray | None = None,
    levels: int = 1,
    max_faces: int = 120000,
) -> tuple[np.ndarray, np.ndarray, np.ndarray | None]:
    """Exact Loop (1987) triangle subdivision with boundary crease preservation and UV interpolation.

    UV may carry any per-vertex attributes (N x k: UVs, colours), interpolated linearly; face i becomes faces 4i..4i+3."""
    V = V.astype(np.float64)
    F = F.astype(np.int32)
    UV = UV.astype(np.float64) if UV is not None else None

    for _ in range(levels):
        if len(F) * 4 > max_faces:
            break
        n_v = len(V)
        # Build undirected edge -> incident opposite vertices map
        e_map: dict[tuple[int, int], list[int]] = {}
        for a, b, c in F:
            for u, v, opp in ((a, b, c), (b, c, a), (c, a, b)):
                key = (u, v) if u < v else (v, u)
                lst = e_map.get(key)
                if lst is None:
                    e_map[key] = [opp]
                else:
                    lst.append(opp)

        edge_index: dict[tuple[int, int], int] = {}
        new_edge_verts = np.zeros((len(e_map), 3), dtype=np.float64)
        new_edge_uv = np.zeros((len(e_map), UV.shape[1]), dtype=np.float64) if UV is not None else None
        boundary_nbrs: dict[int, list[int]] = {}
        all_nbrs: list[list[int]] = [[] for _ in range(n_v)]

        for idx, ((u, v), opps) in enumerate(e_map.items()):
            edge_index[(u, v)] = n_v + idx
            all_nbrs[u].append(v)
            all_nbrs[v].append(u)
            if len(opps) == 2:
                new_edge_verts[idx] = 0.375 * (V[u] + V[v]) + 0.125 * (V[opps[0]] + V[opps[1]])
                if new_edge_uv is not None:
                    new_edge_uv[idx] = 0.5 * (UV[u] + UV[v])
            else:
                new_edge_verts[idx] = 0.5 * (V[u] + V[v])
                if new_edge_uv is not None:
                    new_edge_uv[idx] = 0.5 * (UV[u] + UV[v])
                boundary_nbrs.setdefault(u, []).append(v)
                boundary_nbrs.setdefault(v, []).append(u)

        # Update original ("even") vertices via exact Loop beta weights
        even_verts = V.copy()
        for i in range(n_v):
            bn = boundary_nbrs.get(i)
            if bn and len(bn) == 2:
                even_verts[i] = 0.75 * V[i] + 0.125 * (V[bn[0]] + V[bn[1]])
            elif bn:
                even_verts[i] = V[i]
            else:
                nbrs = all_nbrs[i]
                k = len(nbrs)
                if k < 3:
                    continue
                beta = 0.1875 if k == 3 else (0.625 - (0.375 + 0.25 * np.cos(2.0 * np.pi / k)) ** 2) / k
                even_verts[i] = (1.0 - k * beta) * V[i] + beta * V[nbrs].sum(axis=0)

        # Split each triangle into 4 smooth sub-triangles
        out_F = np.empty((len(F) * 4, 3), dtype=np.int32)
        for fi, (a, b, c) in enumerate(F):
            ab = edge_index[(a, b) if a < b else (b, a)]
            bc = edge_index[(b, c) if b < c else (c, b)]
            ca = edge_index[(c, a) if c < a else (a, c)]
            base = fi * 4
            out_F[base] = (a, ab, ca)
            out_F[base + 1] = (ab, b, bc)
            out_F[base + 2] = (ca, bc, c)
            out_F[base + 3] = (ab, bc, ca)

        V = np.vstack([even_verts, new_edge_verts])
        F = out_F
        if UV is not None and new_edge_uv is not None:
            UV = np.vstack([UV, new_edge_uv])

    return V, F, UV
