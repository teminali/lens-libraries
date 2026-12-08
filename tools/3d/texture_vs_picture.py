"""A model painted from a picture should, seen from the front, show that picture. For the camera-facing surface of a
textured GLB (facing +Z, feet on y = 0, as make3d writes it), read each vertex's colour through its UV and compare with the
picture pixel it lands on (mesh x/y extent laid over the picture's alpha box). Wrong UV order makes the two disagree.
usage: python texture_vs_picture.py model.glb cutout.png [--max 0.10]   -> median colour gap (0..1); exit 1 above --max."""
import sys, argparse, numpy as np, trimesh
from PIL import Image, ImageFilter

ap = argparse.ArgumentParser(); ap.add_argument("glb"); ap.add_argument("picture"); ap.add_argument("--max", type=float, default=0.10); a = ap.parse_args()
m = trimesh.load(a.glb, force="mesh", process=False)
tex = np.asarray(m.visual.material.baseColorTexture.convert("RGB"), np.float32) / 255
H, W = tex.shape[:2]; uv = m.visual.uv                      # trimesh gives GL order (origin bottom-left)
col = tex[np.clip(((1 - uv[:, 1]) * (H - 1)).round().astype(int), 0, H - 1), np.clip((uv[:, 0] * (W - 1)).round().astype(int), 0, W - 1)]
pic = Image.open(a.picture).convert("RGBA"); al = np.asarray(pic)[:, :, 3]
ys, xs = np.nonzero(al > 128); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
rgb = np.asarray(pic.convert("RGB").filter(ImageFilter.GaussianBlur(2)), np.float32) / 255
V = m.vertices; mn, mx = V.min(0), V.max(0)
px = x0 + (V[:, 0] - mn[0]) / (mx[0] - mn[0]) * (x1 - x0); py = y1 - (V[:, 1] - mn[1]) / (mx[1] - mn[1]) * (y1 - y0)
g = 160; cx = np.clip(((px - x0) / (x1 - x0 + 1e-9) * g).astype(int), 0, g - 1); cy = np.clip(((py - y0) / (y1 - y0 + 1e-9) * g).astype(int), 0, g - 1)
cell = cy * g + cx; top = np.full(g * g, -np.inf); np.maximum.at(top, cell, V[:, 2])
front = (V[:, 2] >= top[cell] - 0.01 * (mx[2] - mn[2])) & (m.vertex_normals[:, 2] > 0.3)
pxi, pyi = px[front].round().astype(int), py[front].round().astype(int)
keep = al[pyi, pxi] > 250                                    # well inside the picture's outline
gap = float(np.median(np.abs(col[front][keep] - rgb[pyi[keep], pxi[keep]]).mean(1)))
print(f"{a.glb}: {keep.sum()} front points, median colour gap to the picture {gap:.3f} (max {a.max})")
sys.exit(0 if gap <= a.max else 1)
