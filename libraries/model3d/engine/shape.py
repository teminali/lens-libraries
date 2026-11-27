"""model3d shape analysis (no torch): which way is up and front, colliders by kind, mass, wheels, and the colour palette of a cut-out picture.

Frames: TripoSR meshes are in the input camera's frame (x toward the camera, y picture-right, z picture-up). to_view() maps them to a three.js-like
frame (x picture-right, y picture-up, z toward the camera); orient() then finds gravity and the front there and returns the rotation into the
model frame (+Y up, front +Z). Everything after that works in the model frame in metres.
"""
import numpy as np
from scipy.spatial import ConvexHull, cKDTree
from scipy import ndimage

M_VIEW = np.array([[0, 1, 0], [0, 0, 1], [1, 0, 0]], float)  # view = M_VIEW @ tsr
ROUND_KINDS = ("character", "creature", "plant")
SETTLED = ("prop", "vehicle", "furniture", "building")
DENSITY = {"prop": 120, "furniture": 120, "vehicle": 180, "building": 400, "plant": 250, "character": 1000, "creature": 1000}  # kg per m3 of filled volume


def to_view(V):
    return V @ M_VIEW.T


def _basis(u):
    a = np.array([1.0, 0, 0]) if abs(u[0]) < 0.9 else np.array([0, 0, 1.0])
    e1 = np.cross(u, a); e1 /= np.linalg.norm(e1)
    return e1, np.cross(u, e1)


def _area(p2):
    try:
        h = ConvexHull(p2); return h, h.volume
    except Exception:
        return None, 0.0


def _rot_to(u, v):
    """The smallest rotation taking unit vector u onto v."""
    c = float(np.dot(u, v)); w = np.cross(u, v); s = np.linalg.norm(w)
    if s < 1e-9:
        return np.eye(3) if c > 0 else np.diag([1.0, -1, -1])
    k = w / s; K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + s * K + (1 - c) * K @ K


def _fib(n):
    i = np.arange(n) + 0.5
    phi = np.arccos(1 - 2 * i / n); th = np.pi * (1 + 5 ** 0.5) * i
    return np.stack([np.cos(th) * np.sin(phi), np.cos(phi), np.sin(th) * np.sin(phi)], 1)  # y is the pole


def surface_com(V, F):
    tri = V[F]; a = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    return (tri.mean(1) * a[:, None]).sum(0) / max(a.sum(), 1e-12)


def up_score(H, com, u, kind):
    """How well the object rests with `u` up: share of its footprint that is real support (flat base / wheels / feet), whether the centre of mass
    sits over that support, and a prior that photos are taken upright from level to well above (tilt toward the camera, little roll)."""
    e1, e2 = _basis(u)
    h = H @ u; lo, ext = h.min(), np.ptp(h)
    band = h < lo + 0.03 * ext
    P2 = np.stack([H @ e1, H @ e2], 1)
    hull_f, af = _area(P2)
    hull_s, a_s = _area(P2[band]) if band.sum() >= 3 else (None, 0.0)
    ratio = min(1.0, a_s / max(af, 1e-12))
    margin = -1.0
    if hull_s is not None:
        c2 = np.array([com @ e1, com @ e2])
        margin = -np.max(hull_s.equations[:, :2] @ c2 + hull_s.equations[:, 2]) / max(af, 1e-12) ** 0.5
    stab = ratio / (1 + np.exp(-margin * 25))
    pitch = np.arctan2(u[2], u[1]); roll = np.arcsin(np.clip(u[0], -1, 1))
    off = max(0.0, pitch - 1.0, -0.17 - pitch)
    prior = np.exp(-(roll / 0.3) ** 2 - (off / 0.2) ** 2 - ((pitch - 0.25) / 1.2) ** 2)
    w = 0.4 if kind in ROUND_KINDS else 1.0
    return prior * (stab + 0.02) ** w, ext


def orient(V, F, kind, front="auto"):
    """V: vertices in the view frame. Returns (R 3x3: view -> model frame, info dict)."""
    hull = ConvexHull(V); H = V[hull.vertices]
    com = surface_com(V, F)
    D = _fib(3000); D = D[D[:, 1] > np.cos(np.radians(80))]

    def best(dirs):
        res = [up_score(H, com, u, kind) for u in dirs]
        s = np.array([r[0] for r in res]); ext = np.array([r[1] for r in res])
        if kind in SETTLED:
            s = s * (ext.min() / ext) ** 1.5      # vehicles, furniture, crates and houses lie at their lowest
        elif kind == "character":
            s = s * (ext / ext.max()) ** 3        # people stand tall
        i = int(np.argmax(s)); return dirs[i], s[i]

    u, _ = best(D)
    loc = _fib(4000); loc = loc[loc[:, 1] > np.cos(np.radians(7))]
    u, sc = best(loc @ _rot_to(np.array([0, 1.0, 0]), u).T)
    u = _fit_base(H, u)
    R1 = _rot_to(u, np.array([0, 1.0, 0]))
    P = V @ R1.T
    cam = R1 @ np.array([0, 0, 1.0]); right = R1 @ np.array([1.0, 0, 0])
    cam2, right2 = _unit2(cam[[0, 2]]), _unit2(right[[0, 2]])
    ang, lens, round_ = _min_rect(P[:, [0, 2]])
    axes = [np.array([np.cos(ang), np.sin(ang)]), np.array([-np.sin(ang), np.cos(ang)])]  # long axis first
    want = {"auto": cam2, "back": -cam2, "left": -right2, "right": right2}.get(front, cam2)
    long_first = kind in ("vehicle", "creature")
    if long_first:
        a = axes[0]; f = a if a @ want >= 0 else -a
        if front == "auto" and kind == "creature" and abs(a @ cam2) < 0.35:
            f = _higher_end(P, a)                 # side view: the head end is the higher end
    elif round_ and front == "auto":
        f = cam2
    else:
        cands = [axes[0], -axes[0], axes[1], -axes[1]]
        f = max(cands, key=lambda c: c @ want)
    yaw = np.arctan2(f[0], f[1])                  # rotate f onto +Z about Y
    c, s = np.cos(-yaw), np.sin(-yaw)
    Ry = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    R = Ry @ R1
    tilt = float(np.degrees(np.arccos(np.clip(u[1], -1, 1))))
    return R, {"tilt": round(tilt, 1), "score": round(float(sc), 3), "round": bool(round_)}


def _fit_base(H, u):
    """Levels a flat base exactly: the normal of the plane through the lowest hull points (a box's bottom, four wheels, two feet), when it is near u."""
    h = H @ u; band = H[h < h.min() + 0.03 * np.ptp(h)]
    if len(band) < 4: return u
    c = band - band.mean(0); w, vec = np.linalg.eigh(c.T @ c)
    if w[1] < 0.05 * w[2]: return u                        # contact is a line, not an area
    n = vec[:, 0] * np.sign(vec[:, 0] @ u)
    return n if n @ u > np.cos(np.radians(8)) else u


def _unit2(v):
    n = np.linalg.norm(v); return v / n if n > 1e-9 else np.array([0, 1.0])


def _min_rect(p2):
    """Minimum-area rectangle around 2D points: (angle of its long side, (long, short), roundish?)."""
    h = ConvexHull(p2); q = p2[h.vertices]
    best = None
    for i in range(len(q)):
        e = q[(i + 1) % len(q)] - q[i]; a = np.arctan2(e[1], e[0])
        c, s = np.cos(a), np.sin(a); r = q @ np.array([[c, -s], [s, c]])
        w, d = np.ptp(r[:, 0]), np.ptp(r[:, 1])
        if best is None or w * d < best[0]:
            best = (w * d, a if w >= d else a + np.pi / 2, max(w, d), min(w, d))
    area, a, L, W = best
    roundish = L / W < 1.12 and h.volume / area < 0.86
    return a, (L, W), roundish


def _higher_end(P, a):
    t = P[:, [0, 2]] @ a; lo, hi = np.quantile(t, [0.12, 0.88])
    return a if P[t > hi, 1].max() >= P[t < lo, 1].max() else -a


# ---- placement ----------------------------------------------------------------------------------------------------------------------------------
def place(V, size):
    """Scale to the asked size ({height|length|width: metres}), centre on x/z, stand on y = 0. Returns (V, scale)."""
    ext = np.ptp(V, 0)
    if "height" in size:
        k = size["height"] / ext[1]
    elif "length" in size:
        k = size["length"] / max(ext[0], ext[2])
    else:
        k = size["width"] / ext[0]
    V = V * k
    mn, mx = V.min(0), V.max(0)
    return V - np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2]), k


# ---- colliders, mass, wheels -----------------------------------------------------------------------------------------------------------------
def voxels(V, F, res=22):
    """Filled occupancy grid of the mesh: (occ bool [nx,ny,nz], origin, pitch)."""
    import trimesh
    m = trimesh.Trimesh(V, F, process=False)
    pitch = np.ptp(V, 0).max() / res
    vg = m.voxelized(pitch)
    try:
        vg = vg.fill()
    except Exception:
        pass
    occ = vg.matrix.astype(bool)
    occ = ndimage.binary_fill_holes(ndimage.binary_closing(occ, iterations=1))
    origin = vg.indices_to_points(np.zeros((1, 3), int))[0]
    return occ, origin, pitch


def voxel_boxes(occ, origin, pitch, max_boxes=4, cover=0.9, fill=0.85):
    """A few boxes that cover the filled voxels: each grows from the deepest uncovered voxel while its new faces stay mostly filled."""
    left = occ.copy(); total = occ.sum(); boxes = []
    depth = ndimage.distance_transform_edt(occ)
    while left.sum() > (1 - cover) * total and len(boxes) < max_boxes:
        d = np.where(left, depth, 0); seed = np.array(np.unravel_index(np.argmax(d), d.shape))
        lo, hi = seed.copy(), seed.copy(); grew = True
        while grew:
            grew = False
            for ax in range(3):
                for sgn in (-1, 1):
                    l2, h2 = lo.copy(), hi.copy()
                    if sgn < 0: l2[ax] -= 1
                    else: h2[ax] += 1
                    if l2[ax] < 0 or h2[ax] >= occ.shape[ax]:
                        continue
                    sl = [slice(l2[i], h2[i] + 1) for i in range(3)]; sl[ax] = slice(l2[ax], l2[ax] + 1) if sgn < 0 else slice(h2[ax], h2[ax] + 1)
                    if occ[tuple(sl)].mean() >= fill:
                        lo, hi, grew = l2, h2, True
        sl = tuple(slice(lo[i], hi[i] + 1) for i in range(3))
        if left[sl].sum() < 0.02 * total:
            left[sl] = False
            if not left.any(): break
            continue
        left[sl] = False
        a, b = origin + (lo - 0.5) * pitch, origin + (hi + 0.5) * pitch
        boxes.append({"type": "box", "size": _r(b - a), "position": _r((a + b) / 2)})
    return boxes


def _r(v, n=3):
    return [round(float(x), n) for x in v]


def slices_y(V, n=40):
    H = V[:, 1].max(); edges = np.linspace(0, H, n + 1)
    return [(edges[i], edges[i + 1], V[(V[:, 1] >= edges[i]) & (V[:, 1] < edges[i + 1])]) for i in range(n)]


def plant_colliders(V):
    """A trunk capsule where the bottom is narrow, plus the canopy as a no-collide sphere."""
    H = V[:, 1].max(); sl = slices_y(V, 40)
    spread = np.array([np.linalg.norm(p[:, [0, 2]] - p[:, [0, 2]].mean(0), axis=1).max() if len(p) > 3 else 0 for _, _, p in sl])
    crown = spread.max(); top = 0; trunk = []
    for i, (a, b, p) in enumerate(sl):
        if len(p) < 4 or spread[i] > 0.3 * crown:
            break
        top = b; trunk.append(p)
    canopyV = V[V[:, 1] > top]
    c = canopyV.mean(0) if len(canopyV) else V.mean(0)
    noc = [{"type": "sphere", "radius": round(float(np.linalg.norm(canopyV - c, axis=1).mean() if len(canopyV) else crown), 3), "position": _r(c), "collide": False}]
    if trunk and top > 0.08 * H:
        T = np.concatenate(trunk); xz = T[:, [0, 2]].mean(0)
        r = float(np.median(np.linalg.norm(T[:, [0, 2]] - xz, axis=1))) * 0.9
        h = min(H, top + 0.25 * (H - top))
        return [{"type": "capsule", "radius": round(max(r, 0.02), 3), "height": round(h, 3), "position": _r([xz[0], h / 2, xz[1]])}], noc, True
    r = 0.35 * crown
    return [{"type": "cylinder", "radius": round(r, 3), "height": round(0.6 * H, 3), "position": _r([c[0], 0.3 * H, c[2]])}], noc, False


def wheels(V):
    """Four wheel guesses for a vehicle facing +Z, from the lower outline of each side: a wheel is where the outline touches the ground, its centre the
    middle of that contact, its radius the circle through the outline between the contact and the underbody's clearance."""
    H = V[:, 1].max(); cx = (V[:, 0].min() + V[:, 0].max()) / 2; cz = (V[:, 2].min() + V[:, 2].max()) / 2
    zs = np.linspace(V[:, 2].min(), V[:, 2].max(), 120); dz = zs[1] - zs[0]
    out = []
    for sx in (-1, 1):
        side = V[((V[:, 0] - cx) * sx > 0) & (V[:, 1] < 0.6 * H)]
        if len(side) < 20: return []
        env = np.array([side[np.abs(side[:, 2] - z) < dz, 1].min() if np.any(np.abs(side[:, 2] - z) < dz) else np.inf for z in zs])
        clear = np.median(env[np.abs(zs - cz) < 0.15 * np.ptp(zs)]) if np.isfinite(env).any() else 0.2 * H
        clear = float(np.clip(clear, 0.06 * H, 0.45 * H))
        for sz in (-1, 1):
            half = ((zs - cz) * sz > 0) & np.isfinite(env)
            if not half.any(): return []
            touch = half & (env < env[half].min() + 0.025 * H)
            zc = float(np.median(zs[touch]))
            dip = half & (env < 0.85 * clear) & (env > 0.015 * H)
            rs = ((zs[dip] - zc) ** 2 + env[dip] ** 2) / (2 * env[dip]) if dip.any() else np.array([0.17 * H])
            r = float(np.clip(np.median(rs), 0.08 * H, 0.3 * H))
            near = side[(np.abs(side[:, 2] - zc) < r) & (side[:, 1] < 2 * r)]
            x = (near[:, 0].max() if sx > 0 else near[:, 0].min()) if len(near) else cx + sx * 0.4 * np.ptp(V[:, 0])
            out.append({"position": _r([x - sx * 0.35 * r, r, zc]), "radius": round(r, 3), "side": "left" if sx > 0 else "right", "end": "front" if sz > 0 else "rear"})
    return out


def colliders_for(kind, V, F, plan=None):
    """Colliders (collide.js hints in the model frame), extra no-collide parts, mass guess and kind details."""
    import trimesh
    occ, origin, pitch = voxels(V, F)
    m = trimesh.Trimesh(V, F, process=False)
    vox, mv = float(occ.sum() * pitch ** 3), abs(float(m.volume))
    vol = mv if 0.2 * vox < mv <= 1.1 * vox else vox   # the surface's own volume (nearly closed) unless it disagrees with the filled voxels
    ext = np.ptp(V, 0); H = ext[1]
    info = {}
    if kind == "plant":
        cols, noc, trunk = plant_colliders(V)
        tv = np.pi * cols[0]["radius"] ** 2 * cols[0]["height"] if trunk else 0
        return cols, noc, round(tv * 700 + (vol - tv) * 30, 1), info
    if kind == "character":
        r = float(np.clip(min(ext[0], ext[2]) * 0.45, 0.15, 0.6))
        cols = [{"type": "capsule", "radius": round(r, 3), "height": round(H, 3), "position": [0, round(H / 2, 3), 0]}]
    elif kind == "creature":
        if plan == "quadruped":
            zm = (V[:, 2].min() + V[:, 2].max()) / 2
            mid = V[np.abs(V[:, 2] - zm) < 0.1 * ext[2]]
            lo, hi = np.quantile(mid[:, 1], [0.03, 0.97]) if len(mid) > 10 else (0.4 * H, 0.8 * H)
            r = float(max(0.5 * (hi - lo), 0.05)); y = float((lo + hi) / 2)
            z0, z1 = V[:, 2].min() + r, V[:, 2].max() - r
            cols = [{"type": "capsule", "start": _r([0, y, z0]), "end": _r([0, y, z1]), "radius": round(r, 3)},
                    {"type": "box", "size": _r([ext[0] * 0.8, y, ext[2] * 0.7]), "position": _r([0, y / 2, (V[:, 2].min() + V[:, 2].max()) / 2])}]
        else:
            r = float(np.clip(min(ext[0], ext[2]) * 0.45, 0.1, 2))
            cols = [{"type": "capsule", "radius": round(r, 3), "height": round(H, 3), "position": [0, round(H / 2, 3), 0]}]
    else:
        n = {"prop": 3, "furniture": 5, "vehicle": 4, "building": 6}[kind]
        cols = voxel_boxes(occ, origin, pitch, max_boxes=n)
        a, (L, W), round_ = _min_rect(V[:, [0, 2]])
        if kind == "prop" and round_:
            cols = [{"type": "cylinder", "radius": round(float((L + W) / 4), 3), "height": round(float(H), 3), "position": [0, round(H / 2, 3), 0]}]
        if not cols:
            cols = [{"type": "box", "size": _r(ext), "position": [0, round(H / 2, 3), 0]}]
        if kind == "vehicle":
            info["wheels"] = wheels(V)
            info["seat"] = _r([0.22 * ext[0], 0.55 * H, 0.05 * ext[2]])  # driver: left of centre, a little forward
    return cols, [], round(vol * DENSITY[kind], 1), info


# ---- palette ---------------------------------------------------------------------------------------------------------------------------------
def kmeans_colors(px, k=4, iters=12, seed=0):
    """Dominant colours of pixels (N,3 0..255): [(hex, share)] most common first."""
    if len(px) == 0: return []
    rng = np.random.default_rng(seed)
    px = px.astype(float); sample = px[rng.choice(len(px), min(len(px), 6000), replace=False)]
    C = sample[rng.choice(len(sample), min(k, len(sample)), replace=False)]
    for _ in range(iters):
        lab = cKDTree(C).query(sample)[1]
        C = np.array([sample[lab == i].mean(0) if np.any(lab == i) else C[i] for i in range(len(C))])
    lab = cKDTree(C).query(sample)[1]; share = np.bincount(lab, minlength=len(C)) / len(sample)
    order = np.argsort(-share)
    return [("#%02x%02x%02x" % tuple(int(v) for v in C[i]), round(float(share[i]), 2)) for i in order if share[i] > 0.04]


def is_skin(hexc):
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    mx, mn = max(r, g, b), min(r, g, b)
    return mx > 60 and r >= g >= b * 0.9 and 0.12 < (mx - mn) / max(mx, 1) < 0.7 and r - b > 15
