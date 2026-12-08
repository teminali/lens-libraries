"""Arm ends and fingers found on the mesh itself, not laid out by proportion.

The biped template takes the hand from a quantile of the points near a straight arm line: a wide sleeve pulls it short, an arm
that rises or bends leaves the line, the hand bones land on the forearm and the real hand tears when the arm moves (wukong,
2026-12-08: the template hand sat 12-15 cm short of the real one). Here each arm is followed over its own surface:
  - the arm is the piece of the mesh beyond the shoulder (cut by the plane through the shoulder joint), and the distance over
    the surface from that cut orders it from shoulder to fingertips, however it bends;
  - the surface is cut into bands of equal distance; each connected piece of a band is one cross-section, so the pieces'
    centres are the limb's centre line (a Reeb graph). The wrist is the narrowest cross-section in the last stretch before the
    fingertips; the elbow sits on the centre line between shoulder and wrist;
  - past the wrist, one band piece around the palm splits into one per finger at the webs; each branch ends at a fingertip and
    its centres are that finger's centre line, where its bones go. The thumb is the branch that leaves the palm first.
A hand whose fingers the mesh does not separate (a mitten, a fist, a glove, a coarse mesh) keeps a layout sized to the real hand.
An arm the cut does not separate from the body (an arm resting on the hip) keeps the template's chain.
"""
from __future__ import annotations

import numpy as np
from scipy import sparse
from scipy.sparse.csgraph import connected_components, dijkstra

SIDE = {"L": 1, "R": -1}
FINGERS = ["Index", "Middle", "Ring", "Pinky"]


def _unit(v):
    v = np.asarray(v, float)
    return v / max(float(np.linalg.norm(v)), 1e-12)


def _edges(F):
    e = np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    return np.unique(np.sort(e, 1), axis=0)


def _sub(V, E, keep):
    Ek = E[keep[E[:, 0]] & keep[E[:, 1]]]
    w = np.linalg.norm(V[Ek[:, 0]] - V[Ek[:, 1]], axis=1)
    n = len(V)
    G = sparse.coo_matrix((np.r_[w, w], (np.r_[Ek[:, 0], Ek[:, 1]], np.r_[Ek[:, 1], Ek[:, 0]])), shape=(n, n)).tocsr()
    return Ek, w, G


def _slabs(V, Ek, d, step):
    """Reeb graph of d: nodes are the connected pieces of each band [k*step, (k+1)*step); a piece's parent is the piece of the
    band before that it shares the most edges with. Returns (level, centre, radius, vertex count) arrays, parent, vertex->node."""
    n = len(V)
    s = np.full(n, -1); fin = np.isfinite(d); s[fin] = np.floor(d[fin] / step).astype(int)
    sa, sb = s[Ek[:, 0]], s[Ek[:, 1]]
    same = (sa == sb) & (sa >= 0)
    _, lab = connected_components(sparse.coo_matrix((np.ones(same.sum()), (Ek[same, 0], Ek[same, 1])), shape=(n, n)), directed=False)
    verts = np.flatnonzero(s >= 0)
    _, inv = np.unique(lab[verts], return_inverse=True)
    node = np.full(n, -1); node[verts] = inv
    N = int(inv.max()) + 1 if len(inv) else 0
    cnt = np.bincount(inv, minlength=N).astype(float)
    ctr = np.stack([np.bincount(inv, V[verts, k], N) for k in range(3)], 1) / cnt[:, None]
    rad = np.bincount(inv, np.linalg.norm(V[verts] - ctr[inv], axis=1), N) / cnt
    level = np.zeros(N, int); level[inv] = s[verts]
    up = (sb - sa == 1) & (sa >= 0); dn = (sa - sb == 1) & (sb >= 0)
    child = np.r_[node[Ek[up, 1]], node[Ek[dn, 0]]]; par = np.r_[node[Ek[up, 0]], node[Ek[dn, 1]]]
    parent = np.full(N, -1)
    if len(child):
        pairs, c = np.unique(np.stack([child, par], 1), axis=0, return_counts=True)
        order = np.lexsort((-c, pairs[:, 0]))  # per child, the parent with the most shared edges first
        pairs = pairs[order]
        first = np.r_[True, pairs[1:, 0] != pairs[:-1, 0]]
        parent[pairs[first, 0]] = pairs[first, 1]
    return level, ctr, rad, cnt, parent, node


def _chain(parent, leaf):
    out = [leaf]
    while parent[out[-1]] >= 0:
        out.append(parent[out[-1]])
    return out[::-1]


def fit_arms(V: np.ndarray, F: np.ndarray, J: dict, tails: dict, H: float, notes: list) -> dict:
    """Moves ForeArm, Hand and the hand's tail onto the arm the mesh has. Returns per side what fit_fingers needs."""
    E = _edges(F)
    _, _, Gall = _sub(V, E, np.ones(len(V), bool))
    cx = float(J["Hips"][0])
    out = {}
    for S in SIDE:
        side = "Left" if S == "L" else "Right"
        sh = J[f"{side}Arm"]
        # the arm is found from its own end: the farthest point out on this side (between hips and head), and everything
        # nearer to it over the surface than the shoulder is. A flat cut through the shoulder cannot do this in every pose
        # (arms level or down: it takes in the hips and legs); over the surface the hips are far from the hand in any pose.
        lateral = (V[:, 0] - cx) * SIDE[S]
        band = (V[:, 1] > 0.3 * H) & (V[:, 1] < 0.97 * H)
        tip0 = int(np.argmax(np.where(band, lateral, -np.inf)))
        if lateral[tip0] < abs(sh[0] - cx) + 0.05 * H:
            notes.append(f"{side.lower()} arm: does not reach out from the body; kept the template chain")
            continue
        d0 = dijkstra(Gall, indices=tip0)
        d_sh = float(np.median(d0[np.argsort(np.linalg.norm(V - sh, axis=1))[:30]]))
        piece = np.isfinite(d0) & (d0 <= d_sh)
        if not np.isfinite(d_sh) or piece.sum() < 60 or piece.sum() > 0.25 * len(V):
            notes.append(f"{side.lower()} arm: not separate from the body; kept the template chain")
            continue
        Ek, w, G = _sub(V, E, piece)
        src = np.flatnonzero(piece & (d0 > d_sh - 0.015 * H))  # the shoulder end of the arm
        if not len(src):
            continue
        d = dijkstra(G, indices=src, min_only=True); d[~piece] = np.inf
        tip_i = int(np.argmax(np.where(np.isfinite(d), d, -1)))
        dt = float(d[tip_i])
        step = max(0.0035 * H, float(np.quantile(w, 0.9)) if len(w) else 0.0)
        level, ctr, rad, cnt, parent, node = _slabs(V, Ek, d, step)
        main = _chain(parent, node[tip_i])
        dl = (level[main] + 0.5) * step
        # the wrist: the narrowest cross-section where a wrist can be (a hand is 8.5-14% of the height from wrist to
        # fingertips); a flat palm or a bandaged forearm can be as narrow, so the window, not the narrowness alone, decides
        win = [i for i, x in enumerate(dl) if dt - 0.14 * H < x < dt - 0.085 * H]
        if len(main) < 8 or not win:
            notes.append(f"{side.lower()} arm: too short a surface path to read; kept the template chain")
            continue
        k = min(win, key=lambda i: rad[main[i]])
        # the elbow: on the centre line, 55% of the way from the shoulder joint to the wrist (upper arm : forearm ~ 55 : 45)
        reach = np.linalg.norm(ctr[main] - sh, axis=1)
        ke = int(np.argmin(np.abs(reach[:k + 1] - 0.55 * float(np.linalg.norm(ctr[main[k]] - sh)))))
        wrist = ctr[main[k]]
        J[f"{side}ForeArm"] = ctr[main[ke]]
        J[f"{side}Hand"] = wrist
        tails[f"{side}Hand"] = V[tip_i]
        out[S] = {"d": d, "node": node, "level": level, "ctr": ctr, "rad": rad, "cnt": cnt, "parent": parent, "step": step,
                  "wrist_level": int(level[main[k]]), "wrist": wrist, "tip": V[tip_i], "tip_node": int(node[tip_i])}
        notes.append(f"{side.lower()} arm followed over the mesh: wrist {np.linalg.norm(V[tip_i] - wrist) * 100 / H:.0f}% of the height from the fingertips")
    return out


def fit_fingers(V: np.ndarray, F: np.ndarray, J: dict, tails: dict, H: float, arms: dict, notes: list) -> dict:
    """Puts the 15 finger joints (and the hand bone's tail) of each followed arm on the fingers the mesh has. Returns the
    joints whose skin goes to another joint: fingers the mesh joins move as one (with the middle finger)."""
    follows = {}
    for S, a in arms.items():
        side = "Left" if S == "L" else "Right"
        sx = SIDE[S]
        level, ctr, parent, step = a["level"], a["ctr"], a["parent"], a["step"]
        kids = np.bincount(parent[parent >= 0], minlength=len(level))
        min_len = max(0.012 * H, 2.5 * step)
        br = []
        for leaf in np.flatnonzero(kids == 0):
            ch = _chain(parent, leaf)
            j = len(ch) - 1
            while j > 0 and kids[ch[j - 1]] == 1:
                j -= 1
            split = ch[j - 1] if j > 0 else -1
            seg = ch[j:]
            if split >= 0 and level[split] >= a["wrist_level"] - 1 and (level[leaf] - level[split]) * step >= min_len:
                br.append((leaf, split, seg))
        hand_len = float(np.linalg.norm(a["tip"] - a["wrist"]))
        fwd = _unit(a["tip"] - a["wrist"])
        found = {}
        if len(br) >= 2:
            # the thumb: never the branch that carries the hand's far tip (the middle finger, or the joined four); of the
            # rest, the one that leaves the palm first, and of a tie the one that turns furthest from the hand's direction
            side_br = [b for b in br if a["tip_node"] not in b[2]] or list(br)
            turn = lambda b: float(_unit(ctr[b[0]] - ctr[b[1]]) @ fwd)
            th = min(side_br, key=lambda b: (level[b[1]], turn(b)))
            thumb_ok = (level[th[1]] - a["wrist_level"]) * step < 0.55 * hand_len
            rest = [b for b in br if b is not th] if thumb_ok else list(br)
            if thumb_ok:
                found["Thumb"] = th
            if len(rest) >= 4:
                rest = sorted(rest, key=lambda b: -level[b[0]])[:4]
                ref = ctr[th[0]] if thumb_ok else a["wrist"] + _unit(np.cross(fwd, [0, sx, 0])) * hand_len
                for name, b in zip(FINGERS, sorted(rest, key=lambda b: float(np.linalg.norm(ctr[b[0]] - ref)))):
                    found[name] = b
        if len([k for k in found if k != "Thumb"]) < 4:
            for k in FINGERS:
                found.pop(k, None)
        knuckles = []
        for name, (leaf, split, seg) in found.items():
            pts = ctr[seg]
            tip = pts[-1] + _unit(pts[-1] - pts[-2]) * step * 0.5 if len(pts) > 1 else pts[-1]
            line = np.vstack([pts, tip])
            vis = float(np.linalg.norm(np.diff(line, axis=0), axis=1).sum())
            back = _unit(line[min(2, len(line) - 1)] - line[0])
            if name == "Thumb":  # its root (CMC) is near the wrist, not at the web where the mesh lets it go
                base = a["wrist"] + 0.55 * (ctr[split] - a["wrist"])
            else:
                base = line[0] - back * vis * 0.25  # the knuckle sits inside the palm, behind the web
            line = np.vstack([base, line]); cum = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
            at = lambda f: np.array([np.interp(f * cum[-1], cum, line[:, c]) for c in range(3)])
            for s, f in [(1, 0.0), (2, 0.42), (3, 0.74)]:
                J[f"{side}Hand{name}{s}"] = at(f)
            tails[f"{side}Hand{name}3"] = tip
            if name != "Thumb":
                knuckles.append(base)
        how = ""
        if len(knuckles) < 4:
            thumb_nodes = found["Thumb"][2] if "Thumb" in found else []
            if _lane_fingers(V, J, tails, side, a, thumb_nodes, step):
                how = "; the other four follow the hand's own shape and move as one (the mesh joins them)"
                for name in ("Index", "Ring", "Pinky"):
                    for s_ in (1, 2, 3):
                        follows[f"{side}Hand{name}{s_}"] = f"{side}HandMiddle{s_}"
            else:
                _template_fingers(J, tails, side, a["wrist"], a["tip"], _hand_across(V, J, side, a, thumb_nodes, step), skip=set(found))
                how = "; the rest laid out inside the real hand and moving as one"
                for name in ("Index", "Ring", "Pinky"):
                    for s_ in (1, 2, 3):
                        follows[f"{side}Hand{name}{s_}"] = f"{side}HandMiddle{s_}"
        else:
            tails[f"{side}Hand"] = np.mean(knuckles, 0)
        notes.append(f"{side.lower()} hand: {', '.join(sorted(found)) or 'no fingers'} found as separate fingers on the mesh" + how)
    return follows


def _lane_fingers(V, J, tails, side, a, thumb_nodes, step):
    """Four fingers the mesh joins into one paddle: the paddle past the knuckle line is split into four lanes across the
    hand; each lane's bones run along that lane's own centre line (mid-thickness) to its own far end."""
    d, node = a["d"], a["node"]
    L = float(np.linalg.norm(a["tip"] - a["wrist"])); fwd = _unit(a["tip"] - a["wrist"])
    wl = (a["wrist_level"] + 0.5) * step
    hand = np.flatnonzero(np.isfinite(d) & (d >= wl))
    if len(thumb_nodes):
        hand = hand[~np.isin(node[hand], thumb_nodes)]
    if len(hand) < 60:
        return False
    P = V[hand]; f = (P - a["wrist"]) @ fwd
    across = _hand_across(V, J, side, a, thumb_nodes, step)
    # thumb side first: where the thumb is, else forward (+Z) as the template assumes
    kf = 0.47 * L  # the knuckles: a little under half way from the wrist to the fingertips
    m = f >= kf
    if m.sum() < 40:
        return False
    sP, fP, PP = (P[m] - a["wrist"]) @ across, f[m], P[m]
    lo, hi = np.quantile(sP, [0.03, 0.97]); wdt = (hi - lo) / 4
    if wdt <= 0:
        return False
    knuckles = []
    for k, name in enumerate(FINGERS):
        c = hi - (k + 0.5) * wdt  # Index nearest the thumb
        lane = np.abs(sP - c) < 0.5 * wdt
        if lane.sum() < 8:
            return False
        fl, pl = fP[lane], PP[lane]
        far = float(fl.max())
        if far < 0.75 * L:  # a finger reaches out near the hand's tip; a lane that does not is not a finger (a thumb the mesh did not separate)
            return False
        edges = np.linspace(kf, far, 6)
        pts = []
        for i in range(5):
            b = (fl >= edges[i]) & (fl <= edges[i + 1])
            if b.sum():
                pts.append(pl[b].mean(0))
        if len(pts) < 2:
            return False
        tip = pl[int(np.argmax(fl))]
        base = pts[0] - fwd * (edges[1] - edges[0]) * 0.5
        line = np.vstack([base, pts, tip]); cum = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
        at = lambda q: np.array([np.interp(q * cum[-1], cum, line[:, c3]) for c3 in range(3)])
        for s_, q in [(1, 0.0), (2, 0.42), (3, 0.74)]:
            J[f"{side}Hand{name}{s_}"] = at(q)
        tails[f"{side}Hand{name}3"] = tip
        knuckles.append(base)
    tails[f"{side}Hand"] = np.mean(knuckles, 0)
    return True


def _hand_across(V, J, side, a, thumb_nodes, step):
    """The hand's own width direction (the widest way across it, square to wrist-to-tip), pointing to the thumb's side:
    where the thumb is, else forward (+Z), the side a thumb is on in a T-pose with the palms down."""
    fwd = _unit(a["tip"] - a["wrist"])
    d, node = a["d"], a["node"]
    hand = np.flatnonzero(np.isfinite(d) & (d >= (a["wrist_level"] + 0.5) * step))
    if len(thumb_nodes):
        hand = hand[~np.isin(node[hand], thumb_nodes)]
    if len(hand) >= 20:
        P = V[hand]; f = (P - a["wrist"]) @ fwd
        Q = P - np.outer(f, fwd); Q -= Q.mean(0)
        across = _unit(np.linalg.svd(Q, full_matrices=False)[2][0])
        across = _unit(across - (across @ fwd) * fwd)
    else:
        across = _unit(np.array([0.0, 0.0, 1.0]) - fwd[2] * fwd)
    tdir = (J[f"{side}HandThumb3"] - a["wrist"]) if len(thumb_nodes) else np.array([0.0, 0.0, 1.0])
    return -across if tdir @ across < 0 else across


def _template_fingers(J, tails, side, wrist, tip, across, skip=()):
    """Fingers the mesh does not separate: a hand layout sized to the real wrist-to-fingertip length."""
    L = float(np.linalg.norm(tip - wrist)); fwd = _unit(tip - wrist)
    thumb = across
    spec = {"Thumb": (0.12, 0.30, 0.42), "Index": (0.45, 0.16, 0.50), "Middle": (0.46, 0.04, 0.54), "Ring": (0.45, -0.08, 0.50), "Pinky": (0.43, -0.19, 0.42)}
    knuckles = []
    for name, (along, spread, length) in spec.items():
        if name in skip:
            continue
        base = wrist + fwd * L * along + thumb * L * spread
        d = _unit(fwd + (thumb * 0.6 if name == "Thumb" else 0))
        for s, f in [(1, 0.0), (2, 0.42), (3, 0.74)]:
            J[f"{side}Hand{name}{s}"] = base + d * L * length * f
        tails[f"{side}Hand{name}3"] = base + d * L * length
        if name != "Thumb":
            knuckles.append(base)
    if knuckles:
        tails[f"{side}Hand"] = np.mean(knuckles, 0)
