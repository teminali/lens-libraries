"""TripoSG on Apple Silicon (MPS): an RGBA cut-out of one subject -> a detailed mesh (.glb, untextured).
Experimental runner for the lens model3d engine (2026-12-08). The CUDA-only pieces of upstream are avoided: the hierarchical
marching-cubes decoder (scikit-image) is used instead of the flash decoder (diso), and the background is removed by our own cut-out
(model3d make3d.py cutout), not RMBG-1.4 (non-commercial licence).
usage: python run.py <rgba.png> <out.glb> [--steps 25] [--cfg 7] [--seed 42] [--depth 9] [--dense 6] [--tokens 2048]
"""
import argparse, os, sys, time, types
from pathlib import Path

HERE = Path(__file__).resolve().parent
# TripoSG itself (its MIT source in src/, its weights in weights/TripoSG) is installed by Lens Code, outside the repo
TSG = Path(os.environ.get("LENS_TRIPOSG_DIR", Path.home() / ".cache/lens-models/triposg"))
sys.modules["diso"] = types.SimpleNamespace(DiffDMC=None)  # only the flash decoder uses it
sys.path.insert(0, str(TSG / "src"))

import numpy as np
import torch
from PIL import Image


def framed(rgba: Image.Image, pad=0.1) -> Image.Image:
    """Upstream load_image without CUDA: the subject on white, cropped to its alpha box, padded to a square with a 10% margin."""
    a = np.asarray(rgba.convert("RGBA")).astype(np.float32) / 255.0
    alpha = a[..., 3:4]
    rgb = a[..., :3] * alpha + (1 - alpha)
    ys, xs = np.where(alpha[..., 0] > 0.5)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    crop = rgb[y0:y1, x0:x1]
    h, w = crop.shape[:2]
    side = int(max(w, h) * (1 + 2 * pad))
    out = np.ones((side, side, 3), np.float32)
    oy, ox = (side - h) // 2, (side - w) // 2
    out[oy:oy + h, ox:ox + w] = crop
    return Image.fromarray((out * 255).astype(np.uint8))


def slivers_off(mesh, tiny=0.0005, thin=0.12):
    """The decoder leaves a few loose slivers: tiny pieces that are stick- or sheet-thin (wukong: a 144-triangle stick at the
    shoulder that swung with the arm once rigged). Real separate parts (coins, beads, a held weapon) are chunky or large: kept."""
    parts = mesh.split(only_watertight=False)
    if len(parts) < 2:
        return mesh
    n = len(mesh.faces); big = max(parts, key=lambda p: len(p.faces))
    def sliver(p):
        e = np.sort(np.ptp(p.vertices, axis=0))
        return p is not big and len(p.faces) < tiny * n and e[0] < thin * max(e[2], 1e-9)
    keep = [p for p in parts if not sliver(p)]
    print(f"slivers off: {len(parts) - len(keep)} of {len(parts)} pieces", flush=True)
    import trimesh
    return trimesh.util.concatenate(keep)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("rgba"); ap.add_argument("out")
    ap.add_argument("--steps", type=int, default=25); ap.add_argument("--cfg", type=float, default=7.0)
    ap.add_argument("--seed", type=int, default=42); ap.add_argument("--depth", type=int, default=9); ap.add_argument("--dense", type=int, default=6)
    ap.add_argument("--tokens", type=int, default=2048); ap.add_argument("--save-latents", default="")
    o = ap.parse_args()
    from triposg.pipelines.pipeline_triposg import TripoSGPipeline
    import triposg.inference_utils as iu, band
    band.install(iu)  # same mesh as upstream's band from ~60% fewer decoder points (band.py)
    import trimesh
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    t = time.time()
    pipe = TripoSGPipeline.from_pretrained(str(TSG / "weights/TripoSG")).to(dev, torch.float16)
    print(f"loaded in {time.time() - t:.1f}s on {dev}", flush=True)
    img = framed(Image.open(o.rgba))
    img.save(Path(o.out).with_suffix(".input.png"))
    dec = {"s": 0.0, "n": 0, "pts": 0}
    vdecode = pipe.vae.decode
    def timed_decode(*a, **k):  # where the time goes: the decoder's point queries vs the diffusion steps
        if o.save_latents and dec["n"] == 0: torch.save(a[0].detach().cpu(), o.save_latents)
        t0 = time.time(); r = vdecode(*a, **k)
        if dev == "mps": torch.mps.synchronize()
        dec["s"] += time.time() - t0; dec["n"] += 1; dec["pts"] += int(k["sampled_points"].shape[-2]) if "sampled_points" in k else 0
        return r
    pipe.vae.decode = timed_decode
    t = time.time()
    res = pipe(image=img, generator=torch.Generator(device="cpu").manual_seed(o.seed), num_inference_steps=o.steps,
               guidance_scale=o.cfg, num_tokens=o.tokens, use_flash_decoder=False, dense_octree_depth=o.dense, hierarchical_octree_depth=o.depth).samples[0]
    mesh = slivers_off(trimesh.Trimesh(np.asarray(res[0], np.float32), np.ascontiguousarray(res[1])))
    mesh.export(o.out)
    tot = time.time() - t
    print(f"made {o.out}: {len(mesh.vertices)} vertices, {len(mesh.faces)} triangles in {tot:.1f}s "
          f"(diffusion {tot - dec['s']:.1f}s for {o.steps} steps; decode {dec['s']:.1f}s, {dec['n']} calls, {dec['pts'] / 1e6:.2f}M points)", flush=True)


if __name__ == "__main__":
    main()
