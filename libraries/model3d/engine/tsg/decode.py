"""Decode-only runner: saved TripoSG latents -> mesh, to measure the decoder's band without re-running the diffusion.
usage: python decode.py <latents.pt> <out.glb> [--band upstream|sign] [--logit 2] [--dilate 1] [--dense 7] [--depth 9]
"""
import argparse, os, sys, time, types
from pathlib import Path
HERE = Path(__file__).resolve().parent
# TripoSG itself (its MIT source in src/, its weights in weights/TripoSG) is installed by Lens Code, outside the repo
TSG = Path(os.environ.get("LENS_TRIPOSG_DIR", Path.home() / ".cache/lens-models/triposg"))
sys.modules["diso"] = types.SimpleNamespace(DiffDMC=None)
sys.path.insert(0, str(TSG / "src"))
import torch, numpy as np


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("latents"); ap.add_argument("out")
    ap.add_argument("--band", default="sign"); ap.add_argument("--logit", type=float, default=2.0); ap.add_argument("--dilate", type=int, default=1)
    ap.add_argument("--dense", type=int, default=6); ap.add_argument("--depth", type=int, default=9)
    o = ap.parse_args()
    from triposg.models.autoencoders import TripoSGVAEModel
    import triposg.inference_utils as iu
    import trimesh
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    vae = TripoSGVAEModel.from_pretrained(str(TSG / "weights/TripoSG/vae")).to(dev, torch.float16).eval()
    z = torch.load(o.latents).to(dev, torch.float16)
    if o.band == "sign":
        import band; band.install(iu, o.logit, o.dilate)
    n = {"pts": 0, "q": 0.0}
    def f(x):
        t0 = time.time(); n["pts"] += x.shape[1]; r = vae.decode(z, sampled_points=x).sample
        if dev == "mps": torch.mps.synchronize()
        n["q"] += time.time() - t0; print(f"  call {x.shape[1]/1e6:.2f}M points {time.time() - t0:.1f}s", flush=True); return r
    from skimage import measure as _m
    mc = _m.marching_cubes; n["mc"] = 0.0
    def timed_mc(*a, **k):
        t0 = time.time(); r = mc(*a, **k); n["mc"] += time.time() - t0; return r
    iu.measure.marching_cubes = timed_mc
    t = time.time()
    with torch.no_grad():
        out = iu.hierarchical_extract_geometry(f, dev, bounds=(-1.005, -1.005, -1.005, 1.005, 1.005, 1.005),
                                               dense_octree_depth=o.dense, hierarchical_octree_depth=o.depth)
    v, fc = out[0]
    m = trimesh.Trimesh(v, fc); m.export(o.out)
    print(f"band={o.band} logit={o.logit} dilate={o.dilate}: {n['pts'] / 1e6:.2f}M points, {len(m.faces)} triangles, {time.time() - t:.1f}s (queries {n['q']:.1f}s, marching cubes {n['mc']:.1f}s)", flush=True)


if __name__ == "__main__":
    main()
