"""Synthetic bipeds with known joints, for checking the auto-rig (tools/check-hyperrig-limbs.mjs).

usage: python synthetic_biped.py <out dir>   -> <case>.glb + truth.json for each case
One connected surface per body (capsules and a rounded-box palm merged in a distance field, then marching cubes), like a mesh
from a picture: the rig must find the arms and fingers on it, not assume proportions.
Cases: rise   - T-pose arms rising 20 degrees, wide sleeves on the upper arms, fingers apart (wukong's failure: hands short);
       apose  - arms 40 degrees down, fingers apart;
       mitten - T-pose, the four fingers joined into one paddle (only the thumb apart).
"""
import json, sys
from pathlib import Path

import numpy as np
from skimage import measure
import trimesh

H = 1.75
VOX = 0.004


def cap(a, b, r):
    return {"t": "cap", "a": list(map(float, a)), "b": list(map(float, b)), "r": float(r)}


def body(case):
    sh = []
    for sx in (1, -1):
        sh += [cap([sx * 0.09, 0.86, 0], [sx * 0.10, 0.08, 0], 0.06), cap([sx * 0.10, 0.05, 0.0], [sx * 0.10, 0.05, 0.14], 0.04)]
    sh += [cap([0, 0.88, 0], [0, 1.36, 0], 0.15), cap([0, 1.38, 0], [0, 1.52, 0], 0.05), cap([0, 1.62, 0], [0, 1.62, 0], 0.10)]
    truth = {"case": case, "arms": {}}
    ang = {"rise": 20, "apose": -40, "mitten": 0}[case]
    for S, sx in (("L", 1), ("R", -1)):
        d = np.array([sx * np.cos(np.radians(ang)), np.sin(np.radians(ang)), 0.0])
        a = np.array([-d[1], d[0], 0.0]) * sx  # across the palm, toward the thumb (up in a T-pose, palm facing +Z)
        S0 = np.array([sx * 0.17, 1.33, 0.0])
        E = S0 + d * 0.30; W = E + d * 0.26
        sh += [cap(S0, E, 0.047), cap(E, E + (W - E) * 0.4, 0.040), cap(E + (W - E) * 0.4, E + (W - E) * 0.75, 0.034), cap(E + (W - E) * 0.75, W, 0.026)]  # a forearm that tapers to the wrist
        if case == "rise":
            sh.append(cap(S0 + d * 0.03, S0 + d * 0.24, 0.085))  # a wide sleeve
        palm_c = W + d * 0.05
        sh.append({"t": "box", "c": list(palm_c), "u": list(d), "v": list(a), "h": [0.045, 0.046 if case != "mitten" else 0.04, 0.012], "r": 0.008})
        fingers = {}
        if case == "mitten":
            spec = [("Index", 0.027, 0.0, 0.080), ("Middle", 0.009, 0.0, 0.088), ("Ring", -0.009, 0.0, 0.082), ("Pinky", -0.027, 0.0, 0.070)]
            fr = 0.0125
        else:
            spec = [("Index", 0.039, 9, 0.080), ("Middle", 0.013, 3, 0.088), ("Ring", -0.013, -3, 0.082), ("Pinky", -0.039, -9, 0.068)]
            fr = 0.0085
        for name, s, fan, ln in spec:
            k = W + d * 0.085 + a * s
            fd = np.cos(np.radians(fan)) * d + np.sin(np.radians(fan)) * a
            tip = k + fd * ln
            sh.append(cap(k, tip, fr))
            fingers[name] = {"base": list(k), "tip": list(tip), "r": fr}
        tb = W + d * 0.025 + a * 0.04
        td = (d + a * 1.1) / np.linalg.norm(d + a * 1.1)
        ttip = tb + td * 0.075
        sh.append(cap(tb, ttip, 0.011))
        fingers["Thumb"] = {"base": list(tb), "tip": list(ttip), "r": 0.011}
        truth["arms"][S] = {"shoulder": list(S0), "elbow": list(E), "wrist": list(W), "fingers": fingers}
    truth["shapes"] = sh
    return sh, truth


def sdf(P, shapes):
    out = np.full(len(P), np.inf, np.float32)
    for s in shapes:
        if s["t"] == "cap":
            a, b = np.array(s["a"]), np.array(s["b"]); ab = b - a
            t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
            dd = np.linalg.norm(P - (a + t[:, None] * ab), axis=1) - s["r"]
        else:
            c, u, v = np.array(s["c"]), np.array(s["u"]), np.array(s["v"]); w = np.cross(u, v)
            q = np.abs(np.stack([(P - c) @ u, (P - c) @ v, (P - c) @ w], 1)) - (np.array(s["h"]) - s["r"])
            dd = np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - s["r"]
        np.minimum(out, dd.astype(np.float32), out=out)
    return out


def mesh(shapes):
    lo = np.array([-0.98, -0.01, -0.2]); hi = np.array([0.98, 1.76, 0.22])
    n = np.ceil((hi - lo) / VOX).astype(int) + 1
    xs, ys, zs = [lo[i] + np.arange(n[i]) * VOX for i in range(3)]
    G = np.empty(n, np.float32)
    for i, x in enumerate(xs):  # slab by slab: a 20M-point grid at once would not fit in memory comfortably
        Y, Z = np.meshgrid(ys, zs, indexing="ij")
        P = np.stack([np.full(Y.size, x), Y.ravel(), Z.ravel()], 1)
        G[i] = sdf(P, shapes).reshape(len(ys), len(zs))
    v, f, _, _ = measure.marching_cubes(G, 0.0, spacing=(VOX, VOX, VOX))
    m = trimesh.Trimesh(v + lo, f[:, ::-1], process=True)
    parts = m.split(only_watertight=False)
    return max(parts, key=lambda p: len(p.faces))


if __name__ == "__main__":
    out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
    truths = {}
    for case in ("rise", "apose", "mitten"):
        shapes, truth = body(case)
        m = mesh(shapes)
        m.export(out / f"{case}.glb")
        V = np.asarray(m.vertices)  # the rig centres x/z, plants the feet on y = 0 and scales to the height: the truth moves the same way
        truth["frame"] = {"c": [float((V[:, 0].min() + V[:, 0].max()) / 2), float(V[:, 1].min()), float((V[:, 2].min() + V[:, 2].max()) / 2)],
                          "scale": float(H / (V[:, 1].max() - V[:, 1].min()))}
        truths[case] = truth
        print(f"{case}: {len(m.faces)} triangles", flush=True)
    (out / "truth.json").write_text(json.dumps(truths))
