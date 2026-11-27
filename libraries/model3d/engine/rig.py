"""model3d automatic skeleton: finds joints from a mesh's shape and skins it, with the bone names lens-graphics model.js / animator.js read.

rig(V, F, plan) -> { "joints": [ { name, parent, pos } ], "jidx" (N,4), "w" (N,4), "bones" (standard name -> file name, for loadModel's bones option),
                     "plan": "biped" | "quadruped", "notes": [...] }
V is the mesh in the model frame: metres, feet on y = 0, facing +Z, its left at +X.
biped: A- or T-pose people and upright creatures (legs found by the gap between them, arms by what sticks out of the torso, neck at the narrowest slice).
quadruped: four legs under a horizontal body, head at the front end (+Z), tail when something sticks out behind the hind legs.
Weights: each vertex follows the bones whose segments are nearest (soft falloff, 4 bones at most); limbs never pull vertices across the midline.
"""
import numpy as np

SIDE = {"L": 1, "R": -1}


def _seg_dist(P, a, b):
    ab = b - a; t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)


def _near(V, p, r):
    m = np.linalg.norm(V - p, axis=1) < r
    return V[m].mean(0) if m.sum() >= 3 else p


def biped(V):
    H = V[:, 1].max(); notes = []
    cx = (V[:, 0].min() + V[:, 0].max()) / 2

    def slab(y0, y1):
        return V[(V[:, 1] >= y0) & (V[:, 1] < y1)]

    def zc(y):
        s = slab(y - 0.02 * H, y + 0.02 * H); return float(np.median(s[:, 2])) if len(s) else 0.0

    # crotch: the first height where the gap between the legs closes
    crotch = None
    for y in np.arange(0.12, 0.62, 0.01) * H:
        s = slab(y, y + 0.015 * H)
        c = s[np.abs(s[:, 0] - cx) < 0.12 * H][:, 0]
        if len(c) < 6: continue
        xs = np.sort(c); gaps = np.diff(xs); i = int(np.argmax(gaps))
        gap = gaps[i] > 0.012 * H and abs((xs[i] + xs[i + 1]) / 2 - cx) < 0.06 * H
        if not gap and y > 0.2 * H:
            crotch = y; break
    if crotch is None or crotch > 0.58 * H:
        crotch = 0.47 * H; notes.append("legs not separated (robe or dress?): hips by proportion")
    waist = slab(crotch + 0.1 * H, crotch + 0.14 * H)
    waist = waist[np.abs(waist[:, 0] - cx) < 0.2 * H]
    wx = max((np.ptp(waist[:, 0]) / 2) if len(waist) else 0.1 * H, 0.06 * H)
    sw = float(np.clip(wx * 1.15, 0.08 * H, 0.15 * H))
    up = V[(V[:, 1] > crotch + 0.15 * H) & (V[:, 1] < 0.92 * H)]
    J = {}
    hy = crotch + 0.05 * H
    J["Hips"] = np.array([cx, hy, zc(hy)])
    # neck: the narrowest central slice between the shoulders and the top
    best = None
    for y in np.arange(0.76, 0.94, 0.01) * H:
        s = slab(y, y + 0.012 * H); s = s[np.abs(s[:, 0] - cx) < sw * 1.1]
        if len(s) < 6: continue
        w = np.ptp(s[:, 0])
        if best is None or w < best[0]: best = (w, y)
    ny = best[1] if best else 0.85 * H
    # the spine chain stands straight (animator.js measures it against a vertical spine): one depth, the torso's at the chest
    tz = zc(hy + 0.68 * (ny - hy))
    J["Neck"] = np.array([cx, ny, tz])
    J["Spine"] = np.array([cx, hy + 0.3 * (ny - hy), tz])
    J["Spine1"] = np.array([cx, hy + 0.68 * (ny - hy), tz])
    head = V[V[:, 1] > ny]
    hz = float(np.median(head[:, 2])) if len(head) else tz
    hb = ny + 0.04 * H
    J["Head"] = np.array([cx, hb, tz])
    tails = {"Head": np.array([cx, H, hz])}
    if len(head) > 10:
        zf = np.quantile(head[head[:, 1] < ny + 0.4 * (H - ny), 2], 0.97) if (head[:, 1] < ny + 0.4 * (H - ny)).sum() > 3 else head[:, 2].max()
        depth = max(zf - hz, 0.03 * H)
        J["Jaw"] = np.array([cx, ny + 0.3 * (H - ny), hz - 0.1 * depth])
        tails["Jaw"] = np.array([cx, ny + 0.1 * (H - ny), zf - 0.2 * depth])
    sy = float(np.clip(ny - 0.045 * H, 0.7 * H, 0.86 * H))
    for S, sx in SIDE.items():
        side = "Left" if S == "L" else "Right"
        sh = np.array([cx + sx * sw, sy, zc(sy)])
        J[side + "Shoulder"] = np.array([cx + sx * 0.35 * sw, sy + 0.01 * H, sh[2]])
        J[side + "Arm"] = sh
        arm = up[((up[:, 0] - cx) * sx > wx * 1.3) & (up[:, 1] > crotch + 0.2 * H)]
        if len(arm) > 30 and np.ptp(arm[:, 0]) > 0.08 * H:
            tip = arm[np.argmax(np.linalg.norm(arm - sh, axis=1))]
        else:  # arms down along the body
            notes.append(f"{side.lower()} arm not apart from the body: hung by proportion")
            s = slab(0.38 * H, 0.42 * H); ex = (s[:, 0].max() if sx > 0 else s[:, 0].min()) if len(s) else cx + sx * (sw + 0.03 * H)
            tip = np.array([ex - sx * 0.02 * H, 0.38 * H, sh[2]])
        d = tip - sh; L = np.linalg.norm(d)
        J[side + "ForeArm"] = _near(V, sh + 0.47 * d, 0.06 * L)
        J[side + "Hand"] = _near(V, sh + 0.82 * d, 0.05 * L)
        tails[side + "Hand"] = tip
        legs = V[((V[:, 0] - cx) * sx > 0.01 * H) & (V[:, 1] < crotch)]
        top = legs[legs[:, 1] > crotch - 0.08 * H]
        lx = float(np.median(top[:, 0])) if len(top) > 3 else cx + sx * 0.5 * wx
        J[side + "UpLeg"] = np.array([lx, hy - 0.01 * H, J["Hips"][2]])
        foot = legs[legs[:, 1] < 0.05 * H]
        if len(foot) < 4: foot = legs[legs[:, 1] < np.quantile(legs[:, 1], 0.05)] if len(legs) else np.array([[lx, 0, 0]])
        fz0, fz1 = foot[:, 2].min(), foot[:, 2].max(); fx = float(np.median(foot[:, 0]))
        J[side + "Foot"] = np.array([fx, 0.05 * H, fz0 + 0.28 * (fz1 - fz0)])
        knee_y = (J[side + "UpLeg"][1] + J[side + "Foot"][1]) / 2
        kn = legs[np.abs(legs[:, 1] - knee_y) < 0.02 * H]
        J[side + "Leg"] = np.array([float(np.median(kn[:, 0])) if len(kn) > 3 else (lx + fx) / 2, knee_y, float(np.median(kn[:, 2])) if len(kn) > 3 else J[side + "Foot"][2]])
        J[side + "ToeBase"] = np.array([fx, 0.02 * H, fz0 + 0.72 * (fz1 - fz0)])
        tails[side + "ToeBase"] = np.array([fx, 0.01 * H, fz1])
    parents = {"Hips": None, "Spine": "Hips", "Spine1": "Spine", "Neck": "Spine1", "Head": "Neck", "Jaw": "Head"}
    for side in ("Left", "Right"):
        parents.update({side + "Shoulder": "Spine1", side + "Arm": side + "Shoulder", side + "ForeArm": side + "Arm", side + "Hand": side + "ForeArm",
                        side + "UpLeg": "Hips", side + "Leg": side + "UpLeg", side + "Foot": side + "Leg", side + "ToeBase": side + "Foot"})
    return J, parents, tails, notes, {}


def quadruped(V):
    H = V[:, 1].max(); notes = []
    z0, z1 = V[:, 2].min(), V[:, 2].max(); L = z1 - z0; cx = (V[:, 0].min() + V[:, 0].max()) / 2
    mid = V[np.abs(V[:, 2] - (z0 + z1) / 2) < 0.15 * L]
    belly, back = (np.quantile(mid[:, 1], 0.03), np.quantile(mid[:, 1], 0.97)) if len(mid) > 10 else (0.45 * H, 0.85 * H)
    by = (belly + back) / 2
    legs = V[V[:, 1] < belly - 0.02 * H]
    if len(legs) < 40:
        notes.append("legs not found under the body: placed by proportion"); legs = V[V[:, 1] < 0.35 * H]
    # split legs front / back (2-means on z), then left / right
    c = np.array([np.quantile(legs[:, 2], 0.15), np.quantile(legs[:, 2], 0.85)])
    for _ in range(10):
        lab = np.abs(legs[:, 2][:, None] - c[None]).argmin(1)
        c = np.array([legs[lab == i, 2].mean() if np.any(lab == i) else c[i] for i in range(2)])
    zh, zf = c.min(), c.max()
    J = {"Hips": np.array([cx, by, zh]), "Spine": np.array([cx, by, zh + 0.33 * (zf - zh)]), "Spine1": np.array([cx, by, zf])}
    tails = {}
    snout = V[V[:, 2] > z1 - 0.04 * L].mean(0)
    hd = V[(V[:, 2] > z1 - 0.22 * L) & (V[:, 2] < z1 - 0.06 * L) & (V[:, 1] > by)]
    headc = hd.mean(0) if len(hd) > 5 else snout - np.array([0, 0, 0.1 * L])
    J["Neck"] = np.array([cx, by + 0.3 * (back - by), zf + 0.06 * L])
    J["Head"] = np.array([cx, headc[1], headc[2] - 0.03 * L])
    tails["Head"] = np.array([cx, headc[1], snout[2]])
    J["Jaw"] = np.array([cx, headc[1] - 0.03 * H, headc[2]])
    tails["Jaw"] = np.array([cx, snout[1] - 0.04 * H, snout[2]])
    names = {}
    for S, sx in SIDE.items():
        side = "Left" if S == "L" else "Right"
        for front, (a, b, c3, d) in ((True, ("Arm", "ForeArm", "Hand", "Shoulder")), (False, ("UpLeg", "Leg", "Foot", None))):
            zz = zf if front else zh
            pts = legs[((legs[:, 0] - cx) * sx > 0) & (np.abs(legs[:, 2] - zz) < 0.2 * L)]
            if len(pts) < 5: pts = np.array([[cx + sx * 0.1 * L, 0, zz], [cx + sx * 0.1 * L, belly, zz]])
            lx, lz = float(np.median(pts[:, 0])), float(np.median(pts[:, 2]))
            low = pts[pts[:, 1] < np.quantile(pts[:, 1], 0.1) + 0.02 * H]
            fx, fz = float(np.median(low[:, 0])), float(np.median(low[:, 2]))
            top = np.array([lx, by - 0.1 * (back - belly), lz])
            foot = np.array([fx, 0.06 * belly, fz])
            midp = pts[np.abs(pts[:, 1] - (top[1] + foot[1]) / 2) < 0.04 * H]
            knee = np.array([np.median(midp[:, 0]), (top[1] + foot[1]) / 2, np.median(midp[:, 2])]) if len(midp) > 3 else (top + foot) / 2
            if d:
                J[side + d] = np.array([cx + sx * 0.3 * abs(lx - cx), by + 0.1 * (back - by), zf])
            J[side + a], J[side + b], J[side + c3] = top, knee, foot
            if not front:
                J[side + "ToeBase"] = foot + np.array([0, -0.03 * belly, 0.06 * L]); tails[side + "ToeBase"] = foot + np.array([0, -0.05 * belly, 0.1 * L])
            else:
                tails[side + c3] = foot + np.array([0, -0.05 * belly, 0.06 * L])
    tail = V[(V[:, 2] < zh - 0.06 * L) & (V[:, 1] > belly * 0.8)]
    parents = {"Hips": None, "Spine": "Hips", "Spine1": "Spine", "Neck": "Spine1", "Head": "Neck", "Jaw": "Head"}
    if len(tail) > 0.003 * len(V):
        tip = tail[np.argmin(tail[:, 2])]; base = np.array([cx, by + 0.25 * (back - by), zh - 0.04 * L])
        prev = "Hips"
        for i in range(1, 4):
            p = _near(tail, base + (tip - base) * (i - 1) / 3, 0.08 * L) if i > 1 else base
            J[f"Tail{i}"] = p; parents[f"Tail{i}"] = prev; prev = f"Tail{i}"; names[f"tail{i}"] = f"Tail{i}"
        tails["Tail3"] = tip
    for side in ("Left", "Right"):
        parents.update({side + "Shoulder": "Spine1", side + "Arm": side + "Shoulder", side + "ForeArm": side + "Arm", side + "Hand": side + "ForeArm",
                        side + "UpLeg": "Hips", side + "Leg": side + "UpLeg", side + "Foot": side + "Leg", side + "ToeBase": side + "Foot"})
    return J, parents, tails, notes, names


def rig(V, F, plan=None):
    ext = np.ptp(V, 0)
    plan = plan or ("quadruped" if max(ext[0], ext[2]) > 0.95 * ext[1] and ext[2] >= ext[0] else "biped")
    J, parents, tails, notes, extra = (quadruped if plan == "quadruped" else biped)(V)
    order = []
    def visit(n):
        if n in order or n not in J: return
        if parents[n]: visit(parents[n])
        order.append(n)
    for n in parents: visit(n)
    idx = {n: i for i, n in enumerate(order)}
    joints = [{"name": n, "parent": idx[parents[n]] if parents[n] else -1, "pos": [float(x) for x in J[n]]} for n in order]
    # bone segments: joint -> its main child (or its tail point)
    kids = {n: [c for c in order if parents[c] == n] for n in order}
    main = {"Hips": "Spine", "Spine1": "Neck", "Head": None}
    segs = []
    for n in order:
        if n in tails: b = tails[n]
        elif n in main and main[n] in J: b = J[main[n]]
        elif kids[n]: b = J[kids[n][0]]
        else: b = J[n] + np.array([0, 0.02, 0])
        segs.append((J[n], b))
    H = ext[1]; tau = 0.02 * H if plan == "biped" else 0.025 * max(ext)
    D = np.stack([_seg_dist(V, a, b) for a, b in segs], 1)
    cx = (V[:, 0].min() + V[:, 0].max()) / 2
    for i, n in enumerate(order):                      # limbs do not reach across the midline
        s = 1 if n.startswith("Left") else -1 if n.startswith("Right") else 0
        if s and n not in ("LeftShoulder", "RightShoulder"):
            D[(V[:, 0] - cx) * s < -0.01 * H, i] = np.inf
        if n == "Jaw":                                 # the jaw moves only the lower face
            D[V[:, 1] < J["Neck"][1] + 0.03 * H if plan == "biped" else V[:, 2] < J["Head"][2] - 0.02 * H, i] = np.inf
    W = np.exp(-(D - D.min(1, keepdims=True)) / tau)
    top = np.argsort(-W, 1)[:, :4]
    w = np.take_along_axis(W, top, 1); w[w < 0.02] = 0
    w /= w.sum(1, keepdims=True)
    bones = dict(extra)
    return {"joints": joints, "jidx": top, "w": w, "bones": bones, "plan": plan, "notes": notes, "names": order}
