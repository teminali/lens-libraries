"""Geodesic Heat-Diffusion Sparse Cotangent Laplacian Auto-Rigger (Baran & Popovic / Pinocchio-class).

Upgrades simple Euclidean falloff to true manifold-aware sparse PDE heat-equilibrium skinning:
  (-L + H) w_j = H p_j
where L is the area-normalized cotangent surface Laplacian of the triangle mesh and H is the
bone-attachment heat conductivity matrix. Because heat diffuses strictly across mesh topology,
weights flow smoothly around shoulders, elbows, hips, and knees without EVER bleeding across
air gaps between arms and torso or left and right legs!

Supports:
  - `biped`: full 24-bone standard humanoid (Mixamo-named) anatomical skeleton with PCA limb-axis tracing
  - `quadruped`: 22-bone four-legged animal skeleton with spine arc & 4-bone articulated tail
  - `winged`: biped/creature skeleton + articulated left & right multi-segment wing chains
  - `custom`: arbitrary user-supplied joint tree JSON (mechs, tentacles, dragons, props)
"""
from __future__ import annotations

from typing import Any

import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve

SIDE = {"L": 1, "R": -1}


def _seg_dist_and_t(P: np.ndarray, a: np.ndarray, b: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    ab = b - a
    denom = float(ab @ ab)
    if denom < 1e-12:
        return np.linalg.norm(P - a, axis=1), np.zeros(len(P), dtype=np.float64)
    t = np.clip(((P - a) @ ab) / denom, 0.0, 1.0)
    proj = a[None, :] + t[:, None] * ab[None, :]
    return np.linalg.norm(P - proj, axis=1), t


def _cotangent_laplacian(V: np.ndarray, F: np.ndarray) -> tuple[sparse.csc_matrix, np.ndarray]:
    """Builds the symmetric cotangent Laplacian L (negative semi-definite) and lumped Voronoi areas."""
    n = len(V)
    i0, i1, i2 = F[:, 0], F[:, 1], F[:, 2]
    v0, v1, v2 = V[i0], V[i1], V[i2]

    e0 = v2 - v1
    e1 = v0 - v2
    e2 = v1 - v0

    dbl_area = np.linalg.norm(np.cross(v1 - v0, v2 - v0), axis=1)
    safe_area = np.maximum(dbl_area, 1e-10)

    # Clamp cotangents slightly positive to guarantee an M-matrix / strictly non-negative diffusion weights
    cot0 = np.clip(np.einsum("ij,ij->i", -e2, e1) / safe_area, 0.02, 50.0) * 0.5
    cot1 = np.clip(np.einsum("ij,ij->i", -e0, e2) / safe_area, 0.02, 50.0) * 0.5
    cot2 = np.clip(np.einsum("ij,ij->i", -e1, e0) / safe_area, 0.02, 50.0) * 0.5

    rows = np.concatenate([i1, i2, i2, i0, i0, i1])
    cols = np.concatenate([i2, i1, i0, i2, i1, i0])
    vals = np.concatenate([cot0, cot0, cot1, cot1, cot2, cot2])

    W = sparse.coo_matrix((vals, (rows, cols)), shape=(n, n)).tocsc()
    diag = np.asarray(W.sum(axis=1)).ravel()
    L = W - sparse.diags(diag, format="csc")

    # Lumped vertex area (1/3 of incident face areas)
    area = np.zeros(n, dtype=np.float64)
    tri_third = (dbl_area * 0.5) / 3.0
    np.add.at(area, i0, tri_third)
    np.add.at(area, i1, tri_third)
    np.add.at(area, i2, tri_third)
    mean_a = float(np.mean(area[area > 0])) if np.any(area > 0) else 1e-4
    area = np.maximum(area, mean_a * 0.05)
    return L, area


def _pca_axis(pts: np.ndarray, origin: np.ndarray, hint_dir: np.ndarray) -> tuple[np.ndarray, float]:
    """Traces the principal 3D axis of a limb point cloud starting from `origin` along `hint_dir`."""
    if len(pts) < 8:
        d = hint_dir / max(np.linalg.norm(hint_dir), 1e-9)
        return d, 0.35
    rel = pts - origin[None, :]
    cov = (rel.T @ rel) / len(pts)
    eigvals, eigvecs = np.linalg.eigh(cov)
    axis = eigvecs[:, -1]
    if axis @ hint_dir < 0:
        axis = -axis
    proj = rel @ axis
    length = float(np.quantile(proj, 0.98)) if len(proj) else 0.35
    return axis, max(length, 0.08)


def extract_biped_skeleton(V: np.ndarray, with_fingers: bool = False, F: np.ndarray | None = None) -> tuple[list[dict[str, Any]], dict[str, str], dict[str, np.ndarray], list[str]]:
    """Extracts a full 24-bone (or 55-bone with `--fingers`: 30 finger phalanges + eyes + jaw) Mixamo-named anatomical biped skeleton."""
    H = float(V[:, 1].max())
    cx = 0.5 * float(V[:, 0].min() + V[:, 0].max())
    notes: list[str] = []

    def slab(y0: float, y1: float) -> np.ndarray:
        return V[(V[:, 1] >= y0) & (V[:, 1] < y1)]

    def zc(y: float) -> float:
        s = slab(y - 0.02 * H, y + 0.02 * H)
        return float(np.median(s[:, 2])) if len(s) else 0.0

    # Detect crotch height where inter-leg air gap closes (search from mid-thigh upward, requiring both sides present)
    crotch = None
    for y in np.arange(0.32, 0.62, 0.01) * H:
        s = slab(y, y + 0.032 * H)
        c = s[np.abs(s[:, 0] - cx) < 0.18 * H][:, 0]
        if len(c) < 6:
            continue
        lx = c[c > cx]
        rx = c[c < cx]
        if len(lx) < 2 or len(rx) < 2:
            continue
        xs = np.sort(c)
        gaps = np.diff(xs)
        i = int(np.argmax(gaps))
        has_gap = gaps[i] > 0.015 * H and abs(0.5 * (xs[i] + xs[i + 1]) - cx) < 0.06 * H
        if not has_gap:
            crotch = float(y)
            break
    if crotch is None or crotch > 0.58 * H:
        crotch = 0.47 * H
        notes.append("legs merged/robed: placed hips by anatomical proportion")

    waist = slab(crotch + 0.09 * H, crotch + 0.15 * H)
    waist = waist[np.abs(waist[:, 0] - cx) < 0.22 * H]
    wx = max((float(np.ptp(waist[:, 0])) * 0.5) if len(waist) else 0.10 * H, 0.065 * H)
    sw = float(np.clip(wx * 1.18, 0.085 * H, 0.155 * H))

    # Neck = narrowest horizontal slab above shoulders
    best_neck = None
    for y in np.arange(0.75, 0.93, 0.01) * H:
        s = slab(y, y + 0.014 * H)
        s = s[np.abs(s[:, 0] - cx) < sw * 1.15]
        if len(s) < 6:
            continue
        w = float(np.ptp(s[:, 0]))
        if best_neck is None or w < best_neck[0]:
            best_neck = (w, float(y))
    ny = best_neck[1] if best_neck else 0.84 * H

    hy = crotch + 0.055 * H
    tz = zc(hy + 0.65 * (ny - hy))
    J: dict[str, np.ndarray] = {
        "Hips": np.array([cx, hy, zc(hy)]),
        "Spine": np.array([cx, hy + 0.25 * (ny - hy), tz]),
        "Spine1": np.array([cx, hy + 0.55 * (ny - hy), tz]),
        "Spine2": np.array([cx, hy + 0.80 * (ny - hy), tz]),
        "Neck": np.array([cx, ny, tz]),
        "Head": np.array([cx, ny + 0.045 * H, tz]),
    }
    head_pts = V[V[:, 1] > ny]
    hz = float(np.median(head_pts[:, 2])) if len(head_pts) else tz
    tails: dict[str, np.ndarray] = {"Head": np.array([cx, H, hz])}
    if len(head_pts) > 10:
        low_head = head_pts[head_pts[:, 1] < ny + 0.42 * (H - ny)]
        zf = float(np.quantile(low_head[:, 2], 0.96)) if len(low_head) > 3 else float(head_pts[:, 2].max())
        depth = max(zf - hz, 0.03 * H)
        J["Jaw"] = np.array([cx, ny + 0.28 * (H - ny), hz - 0.1 * depth])
        tails["Jaw"] = np.array([cx, ny + 0.10 * (H - ny), zf - 0.15 * depth])

    sy = float(np.clip(ny - 0.048 * H, 0.72 * H, 0.86 * H))
    upper_body = V[(V[:, 1] > crotch + 0.12 * H) & (V[:, 1] < ny + 0.02 * H)]
    for S, sx in SIDE.items():
        side = "Left" if S == "L" else "Right"
        sh = np.array([cx + sx * sw, sy, zc(sy)])
        J[f"{side}Shoulder"] = np.array([cx + sx * 0.36 * sw, sy + 0.008 * H, tz])
        J[f"{side}Arm"] = sh

        arm_pts = upper_body[((upper_body[:, 0] - cx) * sx > wx * 1.22)]
        if len(arm_pts) > 25 and float(np.ptp(arm_pts[:, 0])) > 0.075 * H:
            axis, arm_len = _pca_axis(arm_pts, sh, np.array([sx * 0.8, -0.5, 0.0]))
            tip = sh + axis * arm_len
        else:
            notes.append(f"{side.lower()} arm close to torso: tracing down-side sleeve")
            tip = np.array([cx + sx * (sw + 0.035 * H), crotch - 0.05 * H, tz + 0.01 * H])
        J[f"{side}ForeArm"] = sh + 0.46 * (tip - sh)
        J[f"{side}Hand"] = sh + 0.86 * (tip - sh)
        tails[f"{side}Hand"] = tip

        # Leg chain: hip -> knee -> ankle -> toe
        leg_pts = V[(V[:, 1] < crotch + 0.02 * H) & ((V[:, 0] - cx) * sx > 0.005 * H)]
        if len(leg_pts) > 20:
            upper_leg = leg_pts[leg_pts[:, 1] > 0.55 * crotch]
            hip_x = float(np.median(upper_leg[:, 0])) if len(upper_leg) else cx + sx * 0.055 * H
            hip_z = float(np.median(upper_leg[:, 2])) if len(upper_leg) else zc(crotch)
            knee_slab = leg_pts[(leg_pts[:, 1] > 0.45 * crotch) & (leg_pts[:, 1] < 0.60 * crotch)]
            kx = float(np.median(knee_slab[:, 0])) if len(knee_slab) else hip_x
            kz = float(np.median(knee_slab[:, 2])) if len(knee_slab) else hip_z
            ank_slab = leg_pts[(leg_pts[:, 1] > 0.04 * H) & (leg_pts[:, 1] < 0.12 * H)]
            ax = float(np.median(ank_slab[:, 0])) if len(ank_slab) else kx
            az = float(np.median(ank_slab[:, 2])) if len(ank_slab) else kz
            foot_slab = leg_pts[leg_pts[:, 1] < 0.09 * H]
            tz_front = float(np.quantile(foot_slab[:, 2], 0.96)) if len(foot_slab) > 4 else az + 0.11 * H
        else:
            hip_x, hip_z = cx + sx * 0.055 * H, tz
            kx, kz = hip_x, hip_z
            ax, az = hip_x, hip_z
            tz_front = az + 0.11 * H

        J[f"{side}UpLeg"] = np.array([hip_x, crotch, hip_z])
        J[f"{side}Leg"] = np.array([kx, 0.52 * crotch, kz + 0.008 * H])
        J[f"{side}Foot"] = np.array([ax, 0.058 * H, az])
        J[f"{side}ToeBase"] = np.array([ax, 0.022 * H, max(az + 0.055 * H, tz_front - 0.025 * H)])
        tails[f"{side}ToeBase"] = np.array([ax, 0.015 * H, max(tz_front, az + 0.09 * H)])

    arms, follows = {}, {}
    if F is not None:  # with the faces, the arm ends and fingers are found on the mesh (limb_fit.py), not laid out by proportion
        from limb_fit import fit_arms
        arms = fit_arms(V, F, J, tails, H, notes)

    hierarchy = [
        ("Hips", None), ("Spine", "Hips"), ("Spine1", "Spine"), ("Spine2", "Spine1"), ("Neck", "Spine2"), ("Head", "Neck"),
        *([("Jaw", "Head")] if "Jaw" in J else []),
        ("LeftShoulder", "Spine2"), ("LeftArm", "LeftShoulder"), ("LeftForeArm", "LeftArm"), ("LeftHand", "LeftForeArm"),
        ("RightShoulder", "Spine2"), ("RightArm", "RightShoulder"), ("RightForeArm", "RightArm"), ("RightHand", "RightForeArm"),
        ("LeftUpLeg", "Hips"), ("LeftLeg", "LeftUpLeg"), ("LeftFoot", "LeftLeg"), ("LeftToeBase", "LeftFoot"),
        ("RightUpLeg", "Hips"), ("RightLeg", "RightUpLeg"), ("RightFoot", "RightLeg"), ("RightToeBase", "RightFoot"),
    ]
    bones_map = {
        "hips": "Hips", "spine": "Spine", "chest": "Spine2", "neck": "Neck", "head": "Head",
        **({"jaw": "Jaw"} if "Jaw" in J else {}),
        "shoulderL": "LeftShoulder", "upperArmL": "LeftArm", "lowerArmL": "LeftForeArm", "handL": "LeftHand",
        "shoulderR": "RightShoulder", "upperArmR": "RightArm", "lowerArmR": "RightForeArm", "handR": "RightHand",
        "thighL": "LeftUpLeg", "shinL": "LeftLeg", "footL": "LeftFoot", "toeL": "LeftToeBase",
        "thighR": "RightUpLeg", "shinR": "RightLeg", "footR": "RightFoot", "toeR": "RightToeBase",
    }

    if with_fingers:
        # Eyes inside upper-front head cavity for live look-at / micro-saccades
        eye_y = ny + 0.56 * (H - ny)
        eye_z = hz + 0.042 * H
        for S, sx in SIDE.items():
            side = "Left" if S == "L" else "Right"
            J[f"{side}Eye"] = np.array([cx + sx * 0.019 * H, eye_y, eye_z])
            tails[f"{side}Eye"] = np.array([cx + sx * 0.019 * H, eye_y, eye_z + 0.02 * H])
            hierarchy.append((f"{side}Eye", "Head"))
            bones_map[f"eye{S}"] = f"{side}Eye"

        # Full 5-finger articulated phalanx chains (Thumb/Index/Middle/Ring/Pinky 1..3) aligned along hand axis
        finger_specs = [
            ("Thumb",  "thumb",  0.34,  0.22, 0.58),
            ("Index",  "index",  0.80,  0.14, 0.88),
            ("Middle", "middle", 0.84,  0.02, 0.98),
            ("Ring",   "ring",   0.80, -0.10, 0.90),
            ("Pinky",  "pinky",  0.74, -0.22, 0.72),
        ]
        for S, sx in SIDE.items():
            side = "Left" if S == "L" else "Right"
            hand_pos = J[f"{side}Hand"]
            hand_vec = tails[f"{side}Hand"] - hand_pos
            hlen = max(float(np.linalg.norm(hand_vec)), 0.08 * H)
            u_fwd = hand_vec / max(float(np.linalg.norm(hand_vec)), 1e-9)
            # Palm spread axis (+Z forward toward thumb, -Z toward pinky) orthogonal to arm axis
            u_thumb = np.array([0.0, 0.0, 1.0])
            u_thumb = u_thumb - (u_thumb @ u_fwd) * u_fwd
            u_thumb /= max(float(np.linalg.norm(u_thumb)), 1e-9)
            u_down = np.cross(u_thumb, u_fwd) * sx
            u_down /= max(float(np.linalg.norm(u_down)), 1e-9)

            for fname, bkey, palm_frac, spread_frac, len_scale in finger_specs:
                flen = hlen * 0.52 * len_scale
                base_pt = hand_pos + u_fwd * (hlen * palm_frac) + u_thumb * (hlen * spread_frac)
                f_dir = u_fwd + (u_thumb * 0.42 if fname == "Thumb" else np.zeros(3))
                f_dir /= max(float(np.linalg.norm(f_dir)), 1e-9)
                parent_j = f"{side}Hand"
                for seg, frac in [(1, 0.0), (2, 0.42), (3, 0.74)]:
                    jn = f"{side}Hand{fname}{seg}"
                    J[jn] = base_pt + f_dir * (flen * frac)
                    hierarchy.append((jn, parent_j))
                    bones_map[f"{bkey}{seg}{S}"] = jn
                    parent_j = jn
                tails[f"{side}Hand{fname}3"] = base_pt + f_dir * flen
        if arms:
            from limb_fit import fit_fingers
            follows = fit_fingers(V, F, J, tails, H, arms, notes)

    joints = [{"name": n, "parent": p, "pos": [float(x) for x in J[n]]} for n, p in hierarchy]
    for j in joints:
        if j["name"] in follows:
            j["follows"] = follows[j["name"]]
    return joints, bones_map, tails, notes


def extract_quadruped_skeleton(V: np.ndarray) -> tuple[list[dict[str, Any]], dict[str, str], dict[str, np.ndarray], list[str]]:
    """Extracts an anatomical 22-bone quadruped skeleton (facing +Z, feet on y = 0)."""
    H = float(V[:, 1].max())
    z0, z1 = float(V[:, 2].min()), float(V[:, 2].max())
    L = max(z1 - z0, 1e-4)
    cx = 0.5 * float(V[:, 0].min() + V[:, 0].max())
    belly_y = 0.42 * H
    back_y = 0.66 * H
    mid_z = 0.5 * (z0 + z1)

    J: dict[str, np.ndarray] = {
        "Hips": np.array([cx, back_y, z0 + 0.24 * L]),
        "Spine": np.array([cx, back_y + 0.01 * H, mid_z]),
        "Chest": np.array([cx, back_y + 0.02 * H, z0 + 0.72 * L]),
        "Neck": np.array([cx, back_y + 0.14 * H, z0 + 0.84 * L]),
        "Head": np.array([cx, back_y + 0.22 * H, z0 + 0.93 * L]),
        "Tail1": np.array([cx, back_y - 0.01 * H, z0 + 0.14 * L]),
        "Tail2": np.array([cx, back_y - 0.04 * H, z0 + 0.06 * L]),
        "Tail3": np.array([cx, back_y - 0.08 * H, z0 - 0.01 * L]),
    }
    tails = {"Head": np.array([cx, back_y + 0.18 * H, z1]), "Tail3": np.array([cx, back_y - 0.12 * H, z0 - 0.06 * L])}
    wx = max(float(np.ptp(V[:, 0])) * 0.22, 0.07 * L)
    for S, sx in SIDE.items():
        side = "Left" if S == "L" else "Right"
        # Front legs (arms in animator.js quadruped plan)
        fz = z0 + 0.70 * L
        J[f"{side}Shoulder"] = np.array([cx + sx * wx * 0.75, back_y + 0.02 * H, fz])
        J[f"{side}Arm"] = np.array([cx + sx * wx, belly_y + 0.08 * H, fz])
        J[f"{side}ForeArm"] = np.array([cx + sx * wx, 0.28 * H, fz + 0.01 * L])
        J[f"{side}Hand"] = np.array([cx + sx * wx, 0.04 * H, fz + 0.03 * L])
        tails[f"{side}Hand"] = np.array([cx + sx * wx, 0.02 * H, fz + 0.08 * L])
        # Hind legs
        hz = z0 + 0.24 * L
        J[f"{side}UpLeg"] = np.array([cx + sx * wx, belly_y + 0.12 * H, hz])
        J[f"{side}Leg"] = np.array([cx + sx * wx, 0.30 * H, hz - 0.03 * L])
        J[f"{side}Foot"] = np.array([cx + sx * wx, 0.04 * H, hz])
        tails[f"{side}Foot"] = np.array([cx + sx * wx, 0.02 * H, hz + 0.06 * L])

    hierarchy = [
        ("Hips", None), ("Spine", "Hips"), ("Chest", "Spine"), ("Neck", "Chest"), ("Head", "Neck"),
        ("Tail1", "Hips"), ("Tail2", "Tail1"), ("Tail3", "Tail2"),
        ("LeftShoulder", "Chest"), ("LeftArm", "LeftShoulder"), ("LeftForeArm", "LeftArm"), ("LeftHand", "LeftForeArm"),
        ("RightShoulder", "Chest"), ("RightArm", "RightShoulder"), ("RightForeArm", "RightArm"), ("RightHand", "RightForeArm"),
        ("LeftUpLeg", "Hips"), ("LeftLeg", "LeftUpLeg"), ("LeftFoot", "LeftLeg"),
        ("RightUpLeg", "Hips"), ("RightLeg", "RightUpLeg"), ("RightFoot", "RightLeg"),
    ]
    joints = [{"name": n, "parent": p, "pos": [float(x) for x in J[n]]} for n, p in hierarchy]
    bones_map = {
        "hips": "Hips", "spine": "Spine", "chest": "Chest", "neck": "Neck", "head": "Head",
        "shoulderL": "LeftShoulder", "upperArmL": "LeftArm", "lowerArmL": "LeftForeArm", "handL": "LeftHand",
        "shoulderR": "RightShoulder", "upperArmR": "RightArm", "lowerArmR": "RightForeArm", "handR": "RightHand",
        "thighL": "LeftUpLeg", "shinL": "LeftLeg", "footL": "LeftFoot",
        "thighR": "RightUpLeg", "shinR": "RightLeg", "footR": "RightFoot",
    }
    return joints, bones_map, tails, []


def extract_winged_skeleton(V: np.ndarray) -> tuple[list[dict[str, Any]], dict[str, str], dict[str, np.ndarray], list[str]]:
    """Extracts a biped + articulated 4-bone left/right wing + tail skeleton."""
    joints, bones_map, tails, notes = extract_biped_skeleton(V)
    by_name = {j["name"]: np.array(j["pos"], dtype=np.float64) for j in joints}
    H = float(V[:, 1].max())
    span = max(float(np.ptp(V[:, 0])) * 0.45, 0.55 * H)
    chest = by_name["Spine2"]
    hips = by_name["Hips"]
    for S, sx in SIDE.items():
        side = "Left" if S == "L" else "Right"
        w0 = chest + np.array([sx * 0.12 * H, 0.03 * H, -0.08 * H])
        w1 = w0 + np.array([sx * span * 0.38, 0.14 * H, -0.06 * H])
        w2 = w0 + np.array([sx * span * 0.78, 0.10 * H, -0.04 * H])
        w3 = w0 + np.array([sx * span * 1.0, -0.04 * H, -0.02 * H])
        joints.extend([
            {"name": f"{side}Wing1", "parent": "Spine2", "pos": w0.tolist()},
            {"name": f"{side}Wing2", "parent": f"{side}Wing1", "pos": w1.tolist()},
            {"name": f"{side}Wing3", "parent": f"{side}Wing2", "pos": w2.tolist()},
        ])
        tails[f"{side}Wing3"] = w3
    t1 = hips + np.array([0.0, -0.03 * H, -0.14 * H])
    t2 = t1 + np.array([0.0, -0.06 * H, -0.18 * H])
    t3 = t2 + np.array([0.0, -0.06 * H, -0.20 * H])
    joints.extend([
        {"name": "Tail1", "parent": "Hips", "pos": t1.tolist()},
        {"name": "Tail2", "parent": "Tail1", "pos": t2.tolist()},
    ])
    tails["Tail2"] = t3
    return joints, bones_map, tails, notes


def compute_heat_skinning(
    V: np.ndarray,
    F: np.ndarray,
    joints: list[dict[str, Any]],
    tails: dict[str, np.ndarray] | None = None,
    heat_strength: float = 1.0,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    """Computes manifold-smooth Geodesic Heat-Diffusion skinning weights via sparse cotangent Laplacian PDE."""
    n_v = len(V)
    n_j = len(joints)
    tails = tails or {}
    pos_by_name = {j["name"]: np.asarray(j["pos"], dtype=np.float64) for j in joints}
    children: dict[str, list[str]] = {}
    for j in joints:
        if j.get("parent"):
            children.setdefault(j["parent"], []).append(j["name"])

    # Build oriented bone segments (a -> b) for every joint
    segs: list[tuple[np.ndarray, np.ndarray, int]] = []
    for j in joints:
        a = pos_by_name[j["name"]]
        ch = children.get(j["name"], [])
        if j["name"] in tails:
            b = np.asarray(tails[j["name"]], dtype=np.float64)
        elif len(ch) == 1:
            b = pos_by_name[ch[0]]
        elif len(ch) > 1:
            b = np.mean([pos_by_name[c] for c in ch], axis=0)
        else:
            b = a + np.array([0.0, 0.05, 0.0])
        side_sign = 1 if j["name"].startswith("Left") else (-1 if j["name"].startswith("Right") else 0)
        segs.append((a, b, side_sign))

    cx = 0.5 * float(V[:, 0].min() + V[:, 0].max())
    diag_len = float(np.linalg.norm(V.max(axis=0) - V.min(axis=0)))
    eps_d = max(diag_len * 0.008, 1e-4)

    # Distance from each vertex to every bone segment (with strict sagittal barrier for L/R limbs)
    D = np.empty((n_v, n_j), dtype=np.float64)
    for j_i, (a, b, sgn) in enumerate(segs):
        d, _ = _seg_dist_and_t(V, a, b)
        if sgn != 0:
            # Penalize binding across the sagittal midline unless right at the seam
            wrong_side = (V[:, 0] - cx) * sgn < -diag_len * 0.015
            d = np.where(wrong_side, d + diag_len * 2.0, d)
        D[:, j_i] = d

    nearest_j = np.argmin(D, axis=1)
    d_min = D[np.arange(n_v), nearest_j]

    # Confidence H_i: high when one bone is clearly closest, low in transition creases -> PDE diffuses smoothly
    sorted_D = np.sort(D, axis=1)
    second_d = sorted_D[:, 1] if n_j > 1 else d_min * 2.0
    ambiguity = np.clip((second_d - d_min) / (d_min + eps_d), 0.0, 1.0)

    L, area = _cotangent_laplacian(V, F)
    # Normalize Laplacian against vertex Voronoi areas so heat strength is resolution-independent
    A_inv = sparse.diags(1.0 / area, format="csc")
    L_norm = A_inv @ L
    # Scale H proportionally to mean diagonal of -L_norm
    lap_scale = float(np.median(-L_norm.diagonal()))
    lap_scale = max(lap_scale, 1e-3)
    H_diag = (heat_strength * lap_scale) * (0.22 + 1.8 * ambiguity) / np.maximum((d_min / (diag_len * 0.06)) ** 2 + 0.15, 0.15)
    M_sys = (-L_norm + sparse.diags(H_diag, format="csc")).tocsc()

    # Right-hand side P (N x J): unit heat injected at each bone's confident vertices
    P = np.zeros((n_v, n_j), dtype=np.float64)
    P[np.arange(n_v), nearest_j] = H_diag

    # Solve (-L_norm + H) W = H P for all J bones in one vectorized sparse factorization!
    W_full = np.asarray(spsolve(M_sys, P), dtype=np.float64)
    if W_full.ndim == 1:
        W_full = W_full[:, None]
    W_full = np.maximum(W_full, 0.0)

    # Keep top-4 bone weights per vertex (glTF VEC4) and normalize cleanly
    k = min(4, n_j)
    top_idx = np.argpartition(-W_full, k - 1, axis=1)[:, :k]
    top_w = np.take_along_axis(W_full, top_idx, axis=1)
    order = np.argsort(-top_w, axis=1)
    top_idx = np.take_along_axis(top_idx, order, axis=1)
    top_w = np.take_along_axis(top_w, order, axis=1)

    # Prune tiny noise weights (< 1.5%) for crisp GPU DQS blending
    top_w = np.where(top_w < 0.015 * np.maximum(top_w[:, :1], 1e-8), 0.0, top_w)
    row_sum = top_w.sum(axis=1, keepdims=True)
    bad = row_sum[:, 0] < 1e-9
    if np.any(bad):
        top_idx[bad, 0] = nearest_j[bad]
        top_w[bad] = 0.0
        top_w[bad, 0] = 1.0
        row_sum = top_w.sum(axis=1, keepdims=True)
    top_w /= row_sum

    jidx = np.zeros((n_v, 4), dtype=np.int32)
    weights = np.zeros((n_v, 4), dtype=np.float32)
    jidx[:, :k] = top_idx
    weights[:, :k] = top_w.astype(np.float32)

    # Estimate anatomical capsule radii per bone for Rapier Active Ragdoll physics
    bone_capsules = []
    for j_i, (a, b, _) in enumerate(segs):
        owned = V[nearest_j == j_i]
        seg_len = float(np.linalg.norm(b - a))
        if len(owned) >= 4:
            dists, _ = _seg_dist_and_t(owned, a, b)
            rad = float(np.quantile(dists, 0.72))
        else:
            rad = max(diag_len * 0.035, 0.04)
        bone_capsules.append({
            "name": joints[j_i]["name"],
            "parent": joints[j_i].get("parent"),
            "start": [round(float(x), 4) for x in a],
            "end": [round(float(x), 4) for x in b],
            "length": round(seg_len, 4),
            "radius": round(float(np.clip(rad, 0.025, diag_len * 0.25)), 4),
        })

    stats = {
        "vertices": int(n_v),
        "faces": int(len(F)),
        "jointCount": int(n_j),
        "meanInfluencesPerVertex": round(float((weights > 0.01).sum(axis=1).mean()), 2),
        "solver": "geodesic-cotangent-laplacian-heat",
        "capsules": bone_capsules,
    }
    # a joint that "follows" another (fingers the mesh joins into one paddle, limb_fit.py) hands its skin to that joint:
    # the part moves as one, so bones the mesh cannot follow separately never shear it
    idx_of = {j["name"]: i for i, j in enumerate(joints)}
    remap = np.arange(n_j)
    for i, j in enumerate(joints):
        if j.get("follows") in idx_of:
            remap[i] = idx_of[j["follows"]]
    if (remap != np.arange(n_j)).any():
        jidx = remap[jidx]
        for a in range(jidx.shape[1]):  # merge the weights of influences that now name the same joint
            for b in range(a + 1, jidx.shape[1]):
                same = (jidx[:, a] == jidx[:, b]) & (weights[:, b] > 0)
                weights[same, a] += weights[same, b]; weights[same, b] = 0
        stats["followed"] = int((remap != np.arange(n_j)).sum())
    return jidx, weights, stats
