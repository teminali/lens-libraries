"""model3d worker: pictures -> upright, real-size, decimated, textured GLB models with colliders (bin/make3d.mjs starts it; not called directly).

Reads one job (JSON) from the file named by argv[1]:
  { "cmd": "make", "jobs": [ { "picture", "kind", "name", "out", "faces": 8000, "front": "auto", "height" | "length" | "width", "texture": 1024, "plan" } ] }
  { "cmd": "figure", "jobs": [ { "picture", "name", "out" } ] }
Prints one JSON line per step and per finished job, then {"done": ...}. TripoSR (MIT) and the background remover load once for the whole batch.
"""
import json, os, sys, time
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import shape  # noqa: E402
from glb import write_glb  # noqa: E402

TSR_DIR = Path(os.environ.get("LENS_TRIPOSR_DIR", Path.home() / ".cache/lens-models/image3d/TripoSR"))
# TripoSG (MIT, VAST-AI + Tripo): a far more detailed shape (faces, fingers, cloth) in ~2-3 minutes; its source, weights and own
# Python live here (installed by Lens Code); our runner, painter and band are in tsg/. Used for characters and creatures when present.
TSG_DIR = Path(os.environ.get("LENS_TRIPOSG_DIR", Path.home() / ".cache/lens-models/triposg"))
WORK = Path(os.environ.get("LENS_IMAGE3D_WORK", Path.home() / ".cache/lens-models/image3d/work"))
DEFAULT_SIZE = {"prop": {"height": 0.6}, "vehicle": {"length": 4.2}, "building": {"height": 7}, "furniture": {"height": 0.9},
                "plant": {"height": 4}, "character": {"height": 1.75}, "creature": {"length": 1.2}}
sys.path.insert(0, str(TSR_DIR))
_st = {}


def say(obj):
    print(json.dumps(obj), flush=True)


def device():
    import torch
    return "mps" if torch.backends.mps.is_available() else "cuda:0" if torch.cuda.is_available() else "cpu"


def rembg_session():
    if "rembg" not in _st:
        import rembg
        _st["rembg"] = rembg.new_session(os.environ.get("LENS_IMAGE3D_REMBG", "isnet-general-use"))  # Apache-2.0, fine in a product; "bria-rmbg" is sharper but CC BY-NC (only with a BRIA licence)
    return _st["rembg"]


def cutout(path, how="auto"):
    """The subject alone (RGBA). A transparent background is kept; a plain one (a studio shot, a render) is keyed out by its colour in a blink;
    anything else goes through rembg (BRIA RMBG, on the CPU: 10-90 s a picture on a busy machine). how: auto | key | ai."""
    im = Image.open(path)
    if im.mode == "RGBA" and im.getextrema()[3][0] < 255:
        return im
    rgb = np.asarray(im.convert("RGB")).astype(np.float32)
    border = np.concatenate([rgb[:3].reshape(-1, 3), rgb[-3:].reshape(-1, 3), rgb[:, :3].reshape(-1, 3), rgb[:, -3:].reshape(-1, 3)])
    bg = np.median(border, 0)
    near = np.linalg.norm(border - bg, axis=1) < 22
    plain = near.mean() > 0.85 and border[near].std(0).max() < 8          # the subject may touch the frame; the rest is one flat colour
    if how == "key" or (how == "auto" and plain):
        from scipy import ndimage
        d = np.linalg.norm(rgb - bg, axis=2)
        fg = ndimage.binary_opening(d > 28, iterations=1)
        lab, n = ndimage.label(fg)
        if n:
            sizes = ndimage.sum(fg, lab, range(1, n + 1)); fg = np.isin(lab, 1 + np.nonzero(sizes >= 0.05 * sizes.max())[0])
        fg = ndimage.binary_fill_holes(fg)
        alpha = np.where(fg, 1.0, np.clip((d - 14) / 14, 0, 1) * ndimage.binary_dilation(fg, iterations=2))
        return Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), "RGBA")
    import rembg
    return rembg.remove(im.convert("RGB"), session=rembg_session())


def model():
    if "tsr" not in _st:
        from tsr.system import TSR
        t = time.time()
        try:
            m = TSR.from_pretrained("stabilityai/TripoSR", config_name="config.yaml", weight_name="model.ckpt")
        except RuntimeError as e:
            if "state_dict" not in str(e):
                raise
            # Wukong run 2 (2026-12-08): an install had replaced the engine's packages (transformers 5 renames the layers the weights were saved with) and the
            # error was a page of layer names. Say what changed; never how to install (a model given install steps rebuilds the engine mid-task).
            import transformers
            raise RuntimeError(f"the 3D engine's packages changed: TripoSR's weights do not fit transformers {transformers.__version__} (it works with the versions in "
                               f"requirements.lock.txt). The engine is installed by Lens Code, not from a task: tell the person the 3D engine needs reinstalling.") from None
        m.renderer.set_chunk_size(131072 if device() != 'cpu' else 8192)
        m.to(device())
        _st["tsr"] = m
        say({"step": "engine loaded", "seconds": round(time.time() - t, 1), "device": device()})
    return _st["tsr"]


def tsr_input(rgba):
    from tsr.utils import resize_foreground
    im = resize_foreground(rgba, 0.85)
    a = np.asarray(im).astype(np.float32) / 255.0
    a = a[:, :, :3] * a[:, :, 3:4] + (1 - a[:, :, 3:4]) * 0.5
    return Image.fromarray((a * 255).astype(np.uint8))


def clean(V, F):
    """Drops floating crumbs and smooths the marching-cubes lumps a little."""
    import trimesh
    m = trimesh.Trimesh(V, F, process=True)
    parts = m.split(only_watertight=False)
    if len(parts) > 1:
        big = max(len(p.faces) for p in parts)
        m = trimesh.util.concatenate([p for p in parts if len(p.faces) >= 0.03 * big])
    trimesh.smoothing.filter_taubin(m, lamb=0.5, nu=-0.53, iterations=6)
    return np.asarray(m.vertices, float), np.asarray(m.faces, np.int64)


def decimate(V, F, faces):
    if len(F) <= faces:
        return V, F
    import fast_simplification
    v, f = fast_simplification.simplify(V.astype(np.float32), F.astype(np.int32), target_count=int(faces))
    return np.asarray(v, float), np.asarray(f, np.int64)


def normals(V, F):
    import trimesh
    return np.asarray(trimesh.Trimesh(V, F, process=False).vertex_normals, np.float32)


def raster_positions(V, F, uv, res):
    """Rasterizes the atlas: for every texel covered by a triangle, its 3D point (res, res, 3) and a mask."""
    pos = np.zeros((res, res, 3), np.float32); mask = np.zeros((res, res), bool)
    P = uv * res - 0.5
    for t in range(len(F)):
        a, b, c = P[F[t]]
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, res - 1), min(y1, res - 1)
        if x1 < x0 or y1 < y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        v0, v1 = b - a, c - a; d = v0[0] * v1[1] - v1[0] * v0[1]
        if abs(d) < 1e-12: continue
        px, py = gx - a[0], gy - a[1]
        l1 = (px * v1[1] - v1[0] * py) / d; l2 = (v0[0] * py - px * v0[1]) / d; l0 = 1 - l1 - l2
        e = -0.6 / max(np.sqrt(abs(d)), 1)
        ins = (l0 >= e) & (l1 >= e) & (l2 >= e)
        if not ins.any(): continue
        w = np.stack([l0[ins], l1[ins], l2[ins]], 1).clip(0, 1); w /= w.sum(1, keepdims=True)
        pos[gy[ins], gx[ins]] = w @ V[F[t]]; mask[gy[ins], gx[ins]] = True
    return pos, mask


def query_colors(code, pts):
    import torch
    m = model(); out = []
    with torch.no_grad():
        for i in range(0, len(pts), 131072):
            p = torch.tensor(pts[i:i + 131072], dtype=torch.float32, device=code.device)
            out.append(m.renderer.query_triplane(m.decoder, p, code)["color"].float().cpu().numpy())
    return np.concatenate(out) if out else np.zeros((0, 3), np.float32)


def bake(Vm, F, to_tsr, code, res):
    """UV-unwraps the low-poly mesh (xatlas) and fills its texture from TripoSR's colour field at each texel's 3D point."""
    import xatlas
    from scipy import ndimage
    vmap, idx, uv = xatlas.parametrize(Vm.astype(np.float32), F.astype(np.uint32))
    pos, mask = raster_positions(Vm[vmap], idx, uv, res)
    tex = np.zeros((res, res, 3), np.float32)
    tex[mask] = query_colors(code, to_tsr(pos[mask]))
    _, (iy, ix) = ndimage.distance_transform_edt(~mask, return_indices=True)
    tex = tex[iy, ix]
    import io
    buf = io.BytesIO(); Image.fromarray((tex.clip(0, 1) * 255 + 0.5).astype(np.uint8)).save(buf, "PNG", optimize=True)
    return vmap, idx, uv, buf.getvalue()


def srgb_to_linear(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def tsg_ready():
    return (TSG_DIR / "weights/TripoSG/transformer/diffusion_pytorch_model.safetensors").exists() and (TSG_DIR / ".venv/bin/python").exists()


def engine_for(job):
    e = job.get("engine", "auto")
    if e == "auto":
        return "triposg" if job.get("kind", "prop") in ("character", "creature") and tsg_ready() else "triposr"
    if e == "triposg" and not tsg_ready():
        raise RuntimeError(f"engine triposg asked for, but TripoSG is not installed in {TSG_DIR} (weights/TripoSG and .venv)")
    return e


def make(job):
    if engine_for(job) == "triposg":
        return make_tsg(job)
    t0 = time.time(); times = {}
    kind = job.get("kind", "prop")
    if kind not in shape.DENSITY:
        raise ValueError(f"unknown kind {kind} (prop, vehicle, building, furniture, plant, creature, character)")
    name = job["name"]; out = Path(job["out"]); out.mkdir(parents=True, exist_ok=True)
    work = WORK / name; work.mkdir(parents=True, exist_ok=True)
    size = {k: float(job[k]) for k in ("height", "length", "width") if job.get(k)} or DEFAULT_SIZE[kind]
    st = os.stat(job["picture"]); key = f"{Path(job['picture']).resolve()}|{st.st_size}|{st.st_mtime}|{job.get('cutout', 'auto')}"
    m = model(); import torch
    if (work / "key.txt").exists() and (work / "key.txt").read_text() == key and (work / "code.pt").exists():
        codes = torch.load(work / "code.pt").to(device()); times["reused"] = True   # same picture as last time: skip cut-out and inference
    else:
        rgba = cutout(job["picture"], job.get("cutout", "auto")); rgba.save(work / "cutout.png")
        img = tsr_input(rgba); img.save(work / "input.png"); times["cutout"] = round(time.time() - t0, 1)
        t = time.time()
        with torch.no_grad():
            codes = m([img], device=device())
        times["infer"] = round(time.time() - t, 1)
        torch.save(codes.cpu(), work / "code.pt"); (work / "key.txt").write_text(key)
    t = time.time()
    res = int(job.get("resolution", 256)); m.set_marching_cubes_resolution(res)
    from torchmcubes import marching_cubes                       # its CPU build: hand it the grid on the CPU
    m.isosurface_helper.mc_func = lambda vol, th: marching_cubes(vol.float().cpu(), th)
    mesh = m.extract_mesh(codes, True, resolution=res)[0]
    times["extract"] = round(time.time() - t, 1); t = time.time()
    Vt, F = clean(np.asarray(mesh.vertices, float), np.asarray(mesh.faces))
    np.savez_compressed(work / "clean.npz", V=Vt, F=F)
    Vv = shape.to_view(Vt)
    R, oinfo = shape.orient(Vv, F, kind, job.get("front", "auto"))
    Vr = Vv @ R.T
    Vm, k = shape.place(Vr, size)
    off = Vr * k - Vm                                              # the constant shift place() applied
    shift = off[0]
    Vm, F = decimate(Vm, F, int(job.get("faces", 8000)))
    to_tsr = lambda P: (((P + shift) / k) @ R) @ shape.M_VIEW     # model frame -> TripoSR frame, for colour queries
    times["shape"] = round(time.time() - t, 1); t = time.time()
    rig = None
    if kind in ("character", "creature") and job.get("rig", True):
        import rig as rigmod
        rig = rigmod.rig(Vm, F, job.get("plan"))
    cols, noc, mass, extra = shape.colliders_for(kind, Vm, F, rig["plan"] if rig else job.get("plan"))
    if job.get("density"): mass = round(mass / shape.DENSITY[kind] * float(job["density"]), 1)
    if job.get("mass"): mass = float(job["mass"])
    times["colliders"] = round(time.time() - t, 1); t = time.time()
    N = normals(Vm, F); res = int(job.get("texture", 1024))
    skin = None
    if res > 0:
        vmap, idx, uv, png = bake(Vm, F, to_tsr, codes[0], res)
        if rig: skin = {"joints": rig["joints"], "jidx": rig["jidx"][vmap], "w": rig["w"][vmap]}
        write_glb(out / f"{name}.glb", Vm[vmap], N[vmap], idx, uvs=uv, png=png, skin=skin, name=name)
        tris = len(idx)
    else:
        col = srgb_to_linear(query_colors(codes[0], to_tsr(Vm)))
        if rig: skin = {"joints": rig["joints"], "jidx": rig["jidx"], "w": rig["w"]}
        write_glb(out / f"{name}.glb", Vm, N, F, colors=col, skin=skin, name=name)
        tris = len(F)
    times["texture"] = round(time.time() - t, 1)
    ext = np.ptp(Vm, 0)
    info = {"name": name, "kind": kind, "file": f"{name}.glb", "size": shape._r(ext), "triangles": int(tris), "colliders": cols, "mass": mass,
            "density": float(job.get("density") or shape.DENSITY[kind]), "orientation": {**oinfo, "front": job.get("front", "auto")}, "source": str(job["picture"])}
    if noc: info["noCollide"] = noc
    info.update(extra)
    if rig:
        info["rig"] = {"plan": rig["plan"], "bones": rig["names"], "boneMap": rig["bones"], "notes": rig["notes"]}
    info["seconds"] = round(time.time() - t0, 1); info["times"] = times
    (out / f"{name}.json").write_text(json.dumps(info, indent=1))
    return info


def make_tsg(job):
    """TripoSG's shape, painted with the picture's own pixels (tsg/paint.py), sized; characters rigged by hyperrig with the
    arm ends and fingers found on the full-detail shape (hyperrig/engine/limb_fit.py)."""
    import subprocess
    t0 = time.time(); times = {"engine": "triposg"}
    kind = job.get("kind", "character")
    if kind not in shape.DENSITY:
        raise ValueError(f"unknown kind {kind} (prop, vehicle, building, furniture, plant, creature, character)")
    name = job["name"]; out = Path(job["out"]); out.mkdir(parents=True, exist_ok=True)
    work = WORK / name; work.mkdir(parents=True, exist_ok=True)
    size = {k: float(job[k]) for k in ("height", "length", "width") if job.get(k)} or DEFAULT_SIZE[kind]
    st = os.stat(job["picture"]); key = f"tsg|{Path(job['picture']).resolve()}|{st.st_size}|{st.st_mtime}|{job.get('cutout', 'auto')}|{job.get('steps', 25)}"
    raw = work / "tsg_shape.glb"
    if (work / "tsg_key.txt").exists() and (work / "tsg_key.txt").read_text() == key and raw.exists():
        rgba = Image.open(work / "cutout.png"); times["reused"] = True   # same picture as last time: the shape is already made
    else:
        rgba = cutout(job["picture"], job.get("cutout", "auto")); rgba.save(work / "cutout.png"); times["cutout"] = round(time.time() - t0, 1)
        t = time.time()
        r = subprocess.run([str(TSG_DIR / ".venv/bin/python"), str(HERE / "tsg/run.py"), str(work / "cutout.png"), str(raw), "--steps", str(int(job.get("steps", 25)))],
                           capture_output=True, text=True, env={**os.environ, "LENS_TRIPOSG_DIR": str(TSG_DIR)})
        if r.returncode != 0 or not raw.exists():
            raise RuntimeError("TripoSG made no shape: " + (r.stderr or r.stdout).strip()[-600:])
        times["shape"] = round(time.time() - t, 1)
        (work / "tsg_key.txt").write_text(key)
    t = time.time()
    sys.path.insert(0, str(HERE / "tsg"))
    from paint import paint, load_mesh as load_glb
    p = paint(str(raw), rgba, faces=int(job.get("faces", 50000)), texture=int(job.get("texture", 2048)), log=lambda m: None)
    times["paint"] = round(time.time() - t, 1); t = time.time()
    Vm, k = shape.place(p["V"], size)
    F = p["F"]
    rig = None
    if kind == "character" and job.get("rig", True):
        sys.path.insert(0, str(HERE.parent.parent / "hyperrig" / "engine"))
        from glb_io import weld
        from heat_skin import extract_biped_skeleton, compute_heat_skinning
        Vr, Fr = load_glb(str(raw))                 # the full-detail shape, turned into the picture's frame and placed the same way
        Vr, _ = shape.place(Vr @ p["R"].T, size)
        _, Vr, Fr = weld(Vr, Fr)
        joints, bones_map, tails, notes = extract_biped_skeleton(Vr, with_fingers=bool(job.get("fingers", True)), F=Fr)
        rep_, Vw, Fw = weld(Vm, F)
        jidx, w, _ = compute_heat_skinning(Vw, Fw, joints, tails=tails)
        names = [j["name"] for j in joints]
        rig = {"joints": [{"name": j["name"], "parent": names.index(j["parent"]) if j.get("parent") else -1, "pos": j["pos"]} for j in joints],
               "jidx": jidx[rep_], "w": w[rep_], "bones": bones_map, "plan": "biped", "notes": notes, "names": names}
    elif kind == "creature" and job.get("rig", True):
        import rig as rigmod
        rig = rigmod.rig(Vm, F, job.get("plan"))
    times["rig"] = round(time.time() - t, 1); t = time.time()
    cols, noc, mass, extra = shape.colliders_for(kind, Vm, F, rig["plan"] if rig else job.get("plan"))
    if job.get("density"): mass = round(mass / shape.DENSITY[kind] * float(job["density"]), 1)
    if job.get("mass"): mass = float(job["mass"])
    import io
    buf = io.BytesIO(); p["image"].save(buf, format="PNG")
    skin = {"joints": rig["joints"], "jidx": rig["jidx"], "w": rig["w"]} if rig else None
    uv = p["uv"] * [1, -1] + [0, 1]               # paint gives GL uvs (origin bottom-left); glTF wants the origin top-left
    write_glb(out / f"{name}.glb", Vm, normals(Vm, F), F, uvs=uv, png=buf.getvalue(), skin=skin, name=name)
    times["write"] = round(time.time() - t, 1)
    ext = np.ptp(Vm, 0)
    info = {"name": name, "kind": kind, "file": f"{name}.glb", "size": shape._r(ext), "triangles": int(len(F)), "colliders": cols, "mass": mass,
            "density": float(job.get("density") or shape.DENSITY[kind]), "engine": "triposg",
            "orientation": {"camera": p["camera"], "outline_match": round(p["match"], 2), "seen": round(p["seen"], 2)}, "source": str(job["picture"])}
    if noc: info["noCollide"] = noc
    info.update(extra)
    if rig:
        info["rig"] = {"plan": rig["plan"], "bones": rig["names"], "boneMap": rig["bones"], "notes": rig["notes"]}
    info["seconds"] = round(time.time() - t0, 1); info["times"] = times
    (out / f"{name}.json").write_text(json.dumps(info, indent=1))
    return info


def figure(job):
    """Palette of a pictured person or creature, as suggested createFigure options (the calling model adjusts them by looking at the picture)."""
    rgba = np.asarray(cutout(job["picture"], job.get("cutout", "auto")).convert("RGBA"))
    a = rgba[:, :, 3] > 128
    ys, xs = np.nonzero(a)
    if len(ys) < 50:
        raise ValueError("no subject found in the picture")
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max(); h, w = y1 - y0 + 1, x1 - x0 + 1

    def region(f0, f1, narrow=1.0):
        r0, r1 = y0 + int(f0 * h), y0 + max(int(f1 * h), int(f0 * h) + 1)
        cx = (x0 + x1) / 2; half = w * narrow / 2
        sub = a[r0:r1].copy(); cols = np.arange(a.shape[1]); sub[:, (cols < cx - half) | (cols > cx + half)] = False
        return rgba[r0:r1][sub][:, :3]

    four = w / h > 1.15
    if four:
        body = shape.kmeans_colors(region(0.0, 0.7), 4)
        return {"suggest": {"kind": "quadruped", "colors": {"fur": body[0][0] if body else "#7a6650"}}, "palette": {"body": body},
                "aspect": round(w / h, 2), "note": "wider than tall: a four-legged creature; set height (shoulder) from what it is"}
    pal = {"hair": shape.kmeans_colors(region(0.0, 0.05, 0.5), 3), "face": shape.kmeans_colors(region(0.06, 0.13, 0.35), 4),
           "top": shape.kmeans_colors(region(0.2, 0.5, 0.6), 4), "bottom": shape.kmeans_colors(region(0.55, 0.88, 0.5), 4),
           "feet": shape.kmeans_colors(region(0.93, 1.0, 1.0), 3)}
    first = lambda k: pal[k][0][0] if pal[k] else None
    skin = next((c for c, _ in pal["face"] if shape.is_skin(c)), None) or next((c for c, _ in pal["top"] + pal["bottom"] if shape.is_skin(c)), None)
    hair = first("hair")
    rgb = lambda c: np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], float)
    bald = hair is not None and skin is not None and np.linalg.norm(rgb(hair) - rgb(skin)) < 40
    nothair = lambda lst: next((c for c, _ in lst if not (skin and shape.is_skin(c))), lst[0][0] if lst else None)
    side = region(0.13, 0.3, 1.0)
    hair_long = bool(hair) and not bald and len(side) and np.mean(np.linalg.norm(side.astype(float) - rgb(hair), axis=1) < 40) > 0.12
    sug = {"kind": "human", "hair": "bald" if bald else "long" if hair_long else "short",
           "colors": {k: v for k, v in {"skin": skin, "hair": None if bald else hair, "shirt": nothair(pal["top"]), "trousers": nothair(pal["bottom"]), "boots": first("feet")}.items() if v},
           "outfit": {"shirt": "long", "trousers": "long", "boots": True}}
    return {"suggest": sug, "palette": pal, "aspect": round(w / h, 2),
            "note": "colours sampled from the cut-out (hair = top 5%, face, top 20-50%, bottom 55-88%, feet); kind, build, height, hair style, sleeves, coat, hat, held item: decide by looking at the picture"}


def main():
    job = json.loads(Path(sys.argv[1]).read_text())
    t0 = time.time(); failed = 0
    for j in job["jobs"]:
        try:
            if job.get("cmd") == "figure":
                r = figure(j); r["name"] = j.get("name", "figure")
                if j.get("out"):
                    Path(j["out"]).mkdir(parents=True, exist_ok=True); (Path(j["out"]) / f"{r['name']}.figure.json").write_text(json.dumps(r, indent=1))
                say({"figure": r})
            else:
                say({"made": make(j)})
        except Exception as e:  # one bad picture must not stop the batch
            import traceback
            failed += 1; say({"error": f"{type(e).__name__}: {e}", "name": j.get("name"), "trace": traceback.format_exc()[-800:]})
    say({"done": True, "jobs": len(job["jobs"]), "failed": failed, "seconds": round(time.time() - t0, 1)})
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
