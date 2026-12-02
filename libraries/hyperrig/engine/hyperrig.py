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

from glb_io import load_mesh, normalize_mesh_pose, write_skinned_glb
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
    V, F, UV = mesh["V"], mesh["F"], mesh["UV"]
    V, _ = normalize_mesh_pose(V, height=args.height)

    if args.smooth > 0:
        V = taubin_smooth(V, F, iters=args.smooth)
    if args.subdiv > 0:
        V, F, UV = loop_subdivide(V, F, UV, levels=min(args.subdiv, 2))
        V, _ = normalize_mesh_pose(V, height=args.height)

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
        joints, bones_map, tails, notes = extract_biped_skeleton(V, with_fingers=args.fingers)

    jidx, weights, stats = compute_heat_skinning(V, F, joints, tails=tails, heat_strength=args.heat)

    name = os.path.splitext(os.path.basename(args.out))[0]
    write_skinned_glb(
        args.out,
        V,
        F,
        joints,
        jidx,
        weights,
        UV=UV,
        material=mesh["material"],
        textures=mesh["textures"],
        samplers=mesh["samplers"],
        images=mesh["images"],
        name=name,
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

    print(json.dumps({"ok": True, "glb": os.path.abspath(args.out), "rig": os.path.abspath(meta_path), "plan": plan, "vertices": stats["vertices"], "faces": stats["faces"], "joints": stats["jointCount"], "solver": stats["solver"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
