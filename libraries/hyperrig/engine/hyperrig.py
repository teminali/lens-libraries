"""Lens HyperRig CLI Engine: Pixar-clean mesh smoothing/subdivision + Geodesic Heat-Diffusion
Auto-Rigging + optional MIT UniRig neural backend.

Usage:
  python3 hyperrig.py <input.glb|obj> --out <output.glb>
      [--plan auto|biped|quadruped|winged|custom]
      [--joints custom_joints.json]
      [--subdiv 0|1|2] [--smooth 6] [--height 1.8]
      [--heat 1.0] [--backend auto|geodesic|unirig]
"""
from __future__ import annotations

import argparse
import json
import os
import sys

import numpy as np

from glb_io import load_mesh, normalize_mesh_pose, weld, write_skinned_glb
from heat_skin import (
    compute_heat_skinning,
    extract_biped_skeleton,
    extract_quadruped_skeleton,
    extract_winged_skeleton,
)
from subdiv import loop_subdivide, taubin_smooth
import unirig_bridge


def _infer_plan(V: np.ndarray) -> str:
    ext = V.max(axis=0) - V.min(axis=0)
    w, h, d = float(ext[0]), float(ext[1]), float(ext[2])
    if d > h * 1.18:
        return "quadruped"
    if w > h * 1.35:
        return "winged"
    return "biped"


def _prop_info(name: str, plan: str, V: np.ndarray, F: np.ndarray, joints: list, bones_map: dict, notes: list, source: str) -> dict:
    """The model3d <name>.json contract (size, colliders, mass, rig) so model3d/src/prop.js createProp() loads a HyperRig output too:
    bipeds through lens-graphics model.js, four-legged rigs through animator.js plan 'quadruped' (model.js would stand them up)."""
    r3 = lambda a: [round(float(x), 3) for x in a]
    ext = V.max(axis=0) - V.min(axis=0)
    H = float(ext[1])
    _, Vw, Fw = weld(V, F)
    vol = abs(float(np.einsum("ij,ij->i", Vw[Fw[:, 0]], np.cross(Vw[Fw[:, 1]], Vw[Fw[:, 2]])).sum()) / 6.0)
    box = float(np.prod(ext))
    vol = vol if 0.05 * box < vol < 0.9 * box else 0.3 * box  # an open or multi-part mesh: guess from the box
    if plan == "quadruped":
        zm = float(V[:, 2].min() + V[:, 2].max()) / 2
        mid = V[np.abs(V[:, 2] - zm) < 0.1 * ext[2]]
        lo, hi = np.quantile(mid[:, 1], [0.03, 0.97]) if len(mid) > 10 else (0.4 * H, 0.8 * H)
        r = max(0.5 * float(hi - lo), 0.05)
        y = float(lo + hi) / 2
        cols = [{"type": "capsule", "start": r3([0, y, V[:, 2].min() + r]), "end": r3([0, y, V[:, 2].max() - r]), "radius": round(r, 3)},
                {"type": "box", "size": r3([ext[0] * 0.8, y, ext[2] * 0.7]), "position": r3([0, y / 2, zm])}]
    else:
        r = float(np.clip(min(ext[0], ext[2]) * 0.45, 0.1, 2.0))
        cols = [{"type": "capsule", "radius": round(r, 3), "height": round(H, 3), "position": [0, round(H / 2, 3), 0]}]
    return {
        "name": name, "kind": "character" if plan == "biped" else "creature", "file": f"{name}.glb", "size": r3(ext), "triangles": int(len(F)),
        "colliders": cols, "mass": round(vol * 1000.0, 1), "density": 1000.0, "source": os.path.abspath(source), "generator": "lens-hyperrig",
        "rig": {"plan": plan, "bones": [j["name"] for j in joints], "boneMap": bones_map, "notes": notes},
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Lens HyperRig: Pixar-clean auto-rigging & geodesic heat skinning")
    ap.add_argument("input", nargs="?", help="Input .glb, .gltf, or .obj mesh")
    ap.add_argument("--out", "-o", help="Output skinned .glb path")
    ap.add_argument("--plan", default="auto", choices=["auto", "biped", "quadruped", "winged", "custom"])
    ap.add_argument("--joints", help="Custom joint hierarchy JSON [{name, parent, pos}] for --plan custom")
    ap.add_argument("--subdiv", type=int, default=0, help="Loop subdivision passes (0..2) for Pixar-smooth silhouettes")
    ap.add_argument("--smooth", type=int, default=4, help="Taubin volume-preserving smoothing iterations (0..12)")
    ap.add_argument("--height", type=float, default=None, help="Target character height in metres (e.g. 1.8)")
    ap.add_argument("--heat", type=float, default=1.0, help="Heat-diffusion stiffness (0.5 softer .. 2.0 tighter)")
    ap.add_argument("--fit-mesh", default=None, help="A denser copy of the same model (same frame) to find the arm ends and fingers on; the skin stays on the input")
    ap.add_argument("--fingers", action="store_true", help="Include full 55-bone face (eyes+jaw) and 30 articulated finger phalanx joints on biped rigs")
    ap.add_argument("--backend", default="auto", choices=["auto", "geodesic", "unirig"])
    ap.add_argument("--unirig-dir", default=None)
    ap.add_argument("--status", action="store_true", help="Print backend availability JSON and exit")
    args = ap.parse_args()

    if args.status:
        print(json.dumps({
            "hyperrig": "1.0.0",
            "geodesic": {"installed": True, "solver": "scipy-cotangent-laplacian"},
            "unirig": unirig_bridge.status(args.unirig_dir),
        }, indent=2))
        return 0

    if not args.input or not args.out:
        ap.error("Provide <input> and --out <output.glb> (or --status)")

    # Optional Tier-2 neural UniRig path when explicitly requested or installed in auto mode
    if args.backend == "unirig" or (args.backend == "auto" and unirig_bridge.find_unirig_dir(args.unirig_dir)):
        try:
            res = unirig_bridge.run_unirig(args.input, args.out, args.unirig_dir)
            print(json.dumps(res, indent=2))
            return 0
        except Exception as exc:
            if args.backend == "unirig":
                print(json.dumps({"error": str(exc)}), file=sys.stderr)
                return 2
            # Auto falls back cleanly to Tier-1 Geodesic Heat-Diffusion solver

    mesh = load_mesh(args.input)
    V, F, UV, N, COL, FM = mesh["V"], mesh["F"], mesh["UV"], mesh["N"], mesh["COLOR"], mesh["FM"]
    used = np.unique(F)
    if len(used) < len(V):  # vertices on no triangle (hidden body under clothes, leftovers) would skew the skeleton fit
        remap = np.full(len(V), -1, dtype=np.int64)
        remap[used] = np.arange(len(used))
        V, F = V[used], remap[F].astype(np.int32)
        UV, N, COL = (a[used] if a is not None else None for a in (UV, N, COL))
    V, _ = normalize_mesh_pose(V, height=args.height)

    # glTF splits vertices at UV / normal / material seams: smooth on the welded mesh so both sides move together (no cracks)
    if args.smooth > 0:
        rep, Vw, Fw = weld(V, F)
        V = taubin_smooth(Vw, Fw, iters=args.smooth)[rep]
        N = None
    if args.subdiv > 0:
        nf = len(F)
        extra = [a for a in (UV if UV is not None else np.zeros((len(V), 2)), COL) if a is not None]
        V, F, A = loop_subdivide(V, F, np.hstack(extra), levels=min(args.subdiv, 2))
        UV = A[:, :2] if UV is not None else None
        COL = A[:, 2:6] if COL is not None else None
        FM = np.repeat(FM, len(F) // nf)
        V, _ = normalize_mesh_pose(V, height=args.height)
        N = None

    plan = _infer_plan(V) if args.plan == "auto" else args.plan
    if plan == "custom":
        if not args.joints:
            ap.error("--plan custom requires --joints <joints.json>")
        with open(args.joints, "r", encoding="utf-8") as jf:
            jdata = json.load(jf)
        joints = jdata["joints"] if isinstance(jdata, dict) else jdata
        bones_map = jdata.get("bones", {}) if isinstance(jdata, dict) else {}
        tails, notes = {}, []
    elif plan == "quadruped":
        joints, bones_map, tails, notes = extract_quadruped_skeleton(V)
    elif plan == "winged":
        joints, bones_map, tails, notes = extract_winged_skeleton(V)
    else:
        if args.fit_mesh:  # fingers decimation has merged are still separate on the dense mesh; same frame and size as the input
            fm = load_mesh(args.fit_mesh)
            Vb, _ = normalize_mesh_pose(fm["V"], height=args.height)
            _, Vb, Fb = weld(Vb, fm["F"])
        else:
            _, Vb, Fb = weld(V, F)  # welded across UV seams, so the surface is one piece for limb_fit
        joints, bones_map, tails, notes = extract_biped_skeleton(Vb, with_fingers=args.fingers, F=Fb)

    rep, Vw, Fw = weld(V, F)
    jidx, weights, stats = compute_heat_skinning(Vw, Fw, joints, tails=tails, heat_strength=args.heat)
    jidx, weights = jidx[rep], weights[rep]
    stats["vertices"], stats["faces"] = int(len(V)), int(len(F))

    name = os.path.splitext(os.path.basename(args.out))[0]
    write_skinned_glb(
        args.out,
        V,
        F,
        joints,
        jidx,
        weights,
        UV=UV,
        textures=mesh["textures"],
        samplers=mesh["samplers"],
        images=mesh["images"],
        name=name,
        N=N,
        COLOR=COL,
        FM=FM,
        materials=mesh["materials"],
        extensions_used=mesh["extensionsUsed"],
    )

    meta = {
        "name": name,
        "glb": os.path.basename(args.out),
        "plan": plan,
        "height": round(float(V[:, 1].max()), 4),
        "subdiv": args.subdiv,
        "smooth": args.smooth,
        "bones": bones_map,
        "joints": joints,
        "notes": notes,
        **stats,
    }
    meta_path = os.path.splitext(args.out)[0] + ".rig.json"
    with open(meta_path, "w", encoding="utf-8") as mf:
        json.dump(meta, mf, indent=2)

    info_path = os.path.splitext(args.out)[0] + ".json"
    with open(info_path, "w", encoding="utf-8") as jf:
        json.dump(_prop_info(name, plan, V, F, joints, bones_map, notes, args.input), jf, indent=1)

    print(json.dumps({"ok": True, "glb": os.path.abspath(args.out), "rig": os.path.abspath(meta_path), "info": os.path.abspath(info_path), "plan": plan, "vertices": stats["vertices"], "faces": stats["faces"], "joints": stats["jointCount"], "solver": stats["solver"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
