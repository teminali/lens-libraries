"""Paint a mesh made from a picture with that picture's own pixels (lens model3d, 2026-12-08).
Every surface point the picture can see gets the picture's colour there (bilinear, never from the cut-out's dark fringe); small
gaps among seen points keep their seen neighbour's colour; the parts the picture cannot see (the back, under the arms) get a
harmonic fill over the surface itself, so colour flows around the body from the seen edges and never through it. The mesh is
lined up with the picture by its outline: the view (front/back/left/right) whose outline matches the picture's best is the camera.
paint(mesh, rgba, faces, texture) -> the mesh in the picture's frame (upright, facing +Z, standing on y = 0), UVs, texture, R.
usage: python paint.py <mesh.glb> <rgba.png> <out.glb> [--faces 120000] [--texture 2048]
"""
import argparse, sys, time
import numpy as np
from PIL import Image


def load_mesh(path):
    import trimesh
    m = trimesh.load(path, force="mesh")
    return np.asarray(m.vertices, np.float64), np.asarray(m.faces, np.int64)


def simplify(V, F, faces):
    if len(F) <= faces:
        return V, F
    import fast_simplification
    v, f = fast_simplification.simplify(V.astype(np.float32), F.astype(np.int32), target_count=int(faces))
    return v.astype(np.float64), f.astype(np.int64)


def samples(n_per_edge):
    """Barycentric points covering a triangle: (k, 3)."""
    pts = [(i / n_per_edge, j / n_per_edge) for i in range(n_per_edge + 1) for j in range(n_per_edge + 1 - i)]
    a = np.array(pts)
    return np.stack([1 - a[:, 0] - a[:, 1], a[:, 0], a[:, 1]], 1)


def views(V):
    """Candidate cameras: rotations that bring each side to the front (looking down -Z, +Y up)."""
    out = {}
    for name, deg in (("front", 0), ("left", 90), ("back", 180), ("right", 270)):
        t = np.radians(deg)
        R = np.array([[np.cos(t), 0, np.sin(t)], [0, 1, 0], [-np.sin(t), 0, np.cos(t)]])
        out[name] = R
    return out


def silhouette(P2, size=256):
    lo, hi = P2.min(0), P2.max(0)
    s = (size - 1) / max(hi - lo)
    ij = np.clip(((P2 - lo) * s).astype(int), 0, size - 1)
    m = np.zeros((size, size), bool)
    m[size - 1 - ij[:, 1], ij[:, 0]] = True
    from scipy import ndimage
    return ndimage.binary_closing(m, iterations=2)


def fit(mask_img, mask_mesh):
    from skimage.transform import resize
    a = resize(mask_img.astype(float), mask_mesh.shape) > 0.5
    return (a & mask_mesh).sum() / max(1, (a | mask_mesh).sum())


def boxed(alpha):
    ys, xs = np.where(alpha)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def paint(mesh, rgba, faces=120000, texture=2048, smooth=10, log=print):
    """mesh: a path or (V, F); rgba: a path or an RGBA PIL image. Returns {V, F, uv, image, R, camera, match, seen}:
    V in the picture's frame (P = mesh @ R.T, feet on y = 0), uv per vertex of V, image the texture (PIL)."""
    t0 = time.time()
    V, F = load_mesh(mesh) if isinstance(mesh, str) else (np.asarray(mesh[0], np.float64), np.asarray(mesh[1]))
    if smooth > 0:  # the decoder's voxel grid leaves stair-steps; their steep risers fail the facing test and smear colour across eyes and cheeks
        import trimesh, trimesh.smoothing
        m = trimesh.Trimesh(V, F, process=False)
        trimesh.smoothing.filter_taubin(m, lamb=0.5, nu=-0.53, iterations=smooth)
        V = np.asarray(m.vertices, np.float64)
    V, F = simplify(V, F, faces)
    im = np.asarray((Image.open(rgba) if isinstance(rgba, str) else rgba).convert("RGBA")).astype(np.float32) / 255.0
    alpha = im[..., 3] > 0.5
    x0, y0, x1, y1 = boxed(alpha)
    crop = im[y0:y1, x0:x1]
    calpha = alpha[y0:y1, x0:x1]
    H, W = calpha.shape
    # the cut-out's edge is a dark fringe (half-covered pixels mixed with the old background) and the transparent pixels
    # hold no real colour: every pixel outside the clean inside takes the colour of the nearest clean pixel, so neither
    # bilinear sampling nor a thin part (fingers, hair tips) that is mostly edge ever picks up the fringe
    from scipy import ndimage as _ndc
    clean = _ndc.binary_erosion(crop[..., 3] > 0.98, iterations=1)
    if clean.any():
        _, (iy, ix) = _ndc.distance_transform_edt(~clean, return_indices=True)
        crop = crop[iy, ix]

    # 1. the camera: the side whose outline matches the picture's (square-padded the same way)
    def square(mask):
        h, w = mask.shape; s = max(h, w); out = np.zeros((s, s), bool); out[(s - h) // 2:(s - h) // 2 + h, (s - w) // 2:(s - w) // 2 + w] = mask; return out
    best = None
    for name, R in views(V).items():
        P = V @ R.T
        sc = fit(square(calpha), silhouette(P[:, :2]))
        if best is None or sc > best[1]:
            best = (name, sc, R)
    name, score, R = best
    P = V @ R.T
    log(f"camera: {name} (outline match {score:.2f})")

    # 2. mesh -> picture pixels: the mesh's x/y box onto the subject's box (one scale, from the height; centred)
    lo, hi = P[:, :2].min(0), P[:, :2].max(0)
    s = H / (hi[1] - lo[1])
    cx_m, cx_i = (lo[0] + hi[0]) / 2, W / 2
    def to_px(Q):
        u = (Q[:, 0] - cx_m) * s + cx_i
        v = (hi[1] - Q[:, 1]) * s
        return u, v

    # 3. depth buffer of the picture's view (points sampled on every face; nearest = largest z, the camera looks down -Z)
    B = samples(4)
    tri = P[F]                                    # (f, 3, 3)
    pts = np.einsum("kj,fjc->fkc", B, tri).reshape(-1, 3)
    u, v = to_px(pts)
    ui, vi = np.clip(u.astype(int), 0, W - 1), np.clip(v.astype(int), 0, H - 1)
    zbuf = np.full(H * W, -np.inf)
    np.maximum.at(zbuf, vi * W + ui, pts[:, 2])
    zbuf = zbuf.reshape(H, W)
    depth_span = P[:, 2].max() - P[:, 2].min()

    # 4. UVs and the texture's 3D points
    import xatlas
    vmap, Fi, UV = xatlas.parametrize(V.astype(np.float32), F.astype(np.uint32))
    Vu = V[vmap]; Pu = P[vmap]
    T = texture
    n = max(2, int(np.ceil(T / np.sqrt(len(Fi)) * 1.5)))
    Bt = samples(n)
    uvp = np.einsum("kj,fjc->fkc", Bt, UV[Fi]).reshape(-1, 2)
    p3 = np.einsum("kj,fjc->fkc", Bt, Pu[Fi]).reshape(-1, 3)
    # face normals (in the camera's frame) for each sample
    e1 = Pu[Fi[:, 1]] - Pu[Fi[:, 0]]; e2 = Pu[Fi[:, 2]] - Pu[Fi[:, 0]]
    fn = np.cross(e1, e2)                          # area-weighted, summed onto the vertices: smooth normals
    vn = np.zeros_like(Pu); np.add.at(vn, Fi.ravel(), np.repeat(fn, 3, axis=0))
    vn /= np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12
    nz = np.einsum("kj,fj->fk", Bt, vn[Fi][:, :, 2]).reshape(-1)
    tu = np.clip((uvp[:, 0] * (T - 1)).astype(int), 0, T - 1)
    tv = np.clip(((1 - uvp[:, 1]) * (T - 1)).astype(int), 0, T - 1)

    # 5. which texture points the picture sees: in front (depth within 1.5% of the nearest), facing the camera
    pu, pv = to_px(p3)
    pui, pvi = np.clip(pu.astype(int), 0, W - 1), np.clip(pv.astype(int), 0, H - 1)
    seen = (np.abs(zbuf[pvi, pui] - p3[:, 2]) < 0.015 * depth_span) & (nz > 0.02) & calpha[pvi, pui]
    col = np.zeros((len(p3), 3), np.float32)
    from scipy import ndimage as _nd
    for ch in range(3):  # bilinear, not the nearest pixel: no blocks
        col[seen, ch] = _nd.map_coordinates(crop[..., ch], [pv[seen] - 0.5, pu[seen] - 0.5], order=1, mode="nearest")
    # 6. the rest: a harmonic fill over the surface itself. Colour flows along the skin from the seen edges, never through
    #    the body (a nearest-point search in 3D took the back's colours from the front: a patchwork of flat patches).
    import scipy.sparse as sp, scipy.sparse.linalg as spl
    nV = len(V)
    fv = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    vnv = np.zeros_like(P); np.add.at(vnv, F.ravel(), np.repeat(fv, 3, axis=0))
    vnv /= np.linalg.norm(vnv, axis=1, keepdims=True) + 1e-12
    qu, qv = to_px(P)
    qui, qvi = np.clip(qu.astype(int), 0, W - 1), np.clip(qv.astype(int), 0, H - 1)
    vseen = (np.abs(zbuf[qvi, qui] - P[:, 2]) < 0.015 * depth_span) & (vnv[:, 2] > 0.2) & calpha[qvi, qui]
    Cv = np.zeros((nV, 3), np.float32)
    for ch in range(3):
        Cv[vseen, ch] = _nd.map_coordinates(crop[..., ch], [qv[vseen] - 0.5, qu[vseen] - 0.5], order=1, mode="nearest")
    un = ~vseen
    if un.any() and vseen.any():
        i = F.ravel(); j = F[:, [1, 2, 0]].ravel()
        A = sp.coo_matrix((np.ones(len(i)), (i, j)), shape=(nV, nV)).tocsr(); A = ((A + A.T) > 0).astype(np.float64)
        L = (sp.diags(np.asarray(A.sum(1)).ravel()) - A).tocsr()
        eps = 1e-6  # pieces with no seen vertex settle on the mean colour instead of making the system singular
        Luu = (L[un][:, un] + eps * sp.eye(int(un.sum()))).tocsc()
        rhs = -(L[un][:, vseen] @ Cv[vseen].astype(np.float64)) + eps * Cv[vseen].mean(0)
        solve = spl.factorized(Luu)
        for ch in range(3):
            Cv[un, ch] = solve(np.ascontiguousarray(rhs[:, ch]))
    fill = np.einsum("kj,fjc->fkc", Bt.astype(np.float32), Cv[vmap][Fi]).reshape(-1, 3)
    col[~seen] = fill[~seen]
    # small gaps among seen points (a sample that just missed the depth or facing test) keep their seen neighbour's colour:
    # the surface fill is per vertex, too coarse for a face; it is for the parts far from anything the picture shows
    from scipy.spatial import cKDTree
    if (~seen).any() and seen.any():
        q = p3[~seen]; lo = q.min(0); g = 1024 / max(1e-9, float((q.max(0) - lo).max()))
        key = np.floor((q - lo) * g).astype(np.int64) @ np.array([1 << 21, 1 << 11, 1], np.int64)
        _, first, inv = np.unique(key, return_index=True, return_inverse=True)
        dist, idx = cKDTree(p3[seen]).query(q[first], k=1, workers=-1, distance_upper_bound=0.01 * float(np.ptp(P, axis=0).max()))
        near = np.isfinite(dist)[inv.ravel()] & (nz[~seen] > 0)  # only gaps facing the camera: through thin cloth the back is near the front too
        un_idx = np.flatnonzero(~seen)
        col[un_idx[near]] = col[seen][idx[inv.ravel()][near]]
    tex = np.zeros((T, T, 3), np.float32)
    tex[tv, tu] = col
    filled = np.zeros((T, T), bool); filled[tv, tu] = True
    # bleed the islands' edges so filtering never shows the empty background
    from scipy import ndimage
    _, (iy, ix) = ndimage.distance_transform_edt(~filled, return_indices=True)
    tex = tex[iy, ix]
    img = Image.fromarray((np.clip(tex, 0, 1) * 255).astype(np.uint8))

    out = Pu.copy(); out[:, 1] -= out[:, 1].min()  # upright as the picture shows it (the chosen camera's frame), standing on y = 0
    log(f"seen from the picture: {seen.mean() * 100:.0f}% of the surface; texture {T}px; {len(Fi)} triangles; {time.time() - t0:.1f}s")
    return {"V": out, "F": Fi, "uv": UV, "image": img, "R": R, "camera": name, "match": float(score), "seen": float(seen.mean())}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mesh"); ap.add_argument("rgba"); ap.add_argument("out")
    ap.add_argument("--faces", type=int, default=120000); ap.add_argument("--texture", type=int, default=2048); ap.add_argument("--smooth", type=int, default=10)
    o = ap.parse_args()
    t0 = time.time()
    r = paint(o.mesh, o.rgba, o.faces, o.texture, o.smooth, log=lambda m: print(m, flush=True))
    import trimesh
    mesh = trimesh.Trimesh(r["V"], r["F"], process=False)
    mesh.visual = trimesh.visual.TextureVisuals(uv=r["uv"], material=trimesh.visual.material.PBRMaterial(baseColorTexture=r["image"], metallicFactor=0.0, roughnessFactor=0.85))
    mesh.export(o.out)
    r["image"].save(o.out.rsplit(".", 1)[0] + "_texture.png")
    print(f"made {o.out} in {time.time() - t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
