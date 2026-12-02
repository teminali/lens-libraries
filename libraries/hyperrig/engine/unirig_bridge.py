"""Tier-2 optional neural auto-rigging bridge for VAST-AI-Research/UniRig (MIT License).

When local UniRig weights & Python runtime are installed (via `LENS_UNIRIG_DIR` or
`~/.cache/lens-models/unirig`), dispatches arbitrary meshes to UniRig's autoregressive skeleton
+ bone-point skinning transformer on CUDA / Apple Silicon MPS / CPU. Otherwise signals the
caller to use Lens's built-in Tier-1 Geodesic Heat-Diffusion Sparse Laplacian rigger cleanly.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from typing import Any

UNIRIG_REPO = "https://github.com/VAST-AI-Research/UniRig"
UNIRIG_HF = "VAST-AI-Research/UniRig"


def find_unirig_dir(explicit: str | None = None) -> str | None:
    candidates = [
        explicit,
        os.environ.get("LENS_UNIRIG_DIR"),
        os.path.expanduser("~/.cache/lens-models/unirig"),
        os.path.expanduser("~/Library/Application Support/lens-libraries/unirig"),
    ]
    for c in candidates:
        if c and os.path.isdir(c) and os.path.exists(os.path.join(c, "run.py")):
            return c
    return None


def detect_torch_device() -> str:
    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            return "cuda"
        if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
            return "mps"
        return "cpu"
    except Exception:
        return "none"


def status(explicit: str | None = None) -> dict[str, Any]:
    d = find_unirig_dir(explicit)
    return {
        "installed": bool(d),
        "dir": d,
        "device": detect_torch_device(),
        "repo": UNIRIG_REPO,
        "huggingface": UNIRIG_HF,
        "license": "MIT",
    }


def run_unirig(input_path: str, out_path: str, explicit_dir: str | None = None) -> dict[str, Any]:
    """Runs local UniRig inference (skeleton + skinning) when installed; raises RuntimeError if absent."""
    u_dir = find_unirig_dir(explicit_dir)
    if not u_dir:
        raise RuntimeError(
            f"UniRig neural backend is not installed locally (checked LENS_UNIRIG_DIR and ~/.cache/lens-models/unirig). "
            f"Clone {UNIRIG_REPO} (MIT) and weights from Hugging Face ({UNIRIG_HF}) or use --backend geodesic."
        )
    device = detect_torch_device()
    if device == "none":
        raise RuntimeError("PyTorch is not available in this Python environment for UniRig inference.")

    py = os.path.join(u_dir, ".venv", "bin", "python")
    if not os.path.exists(py):
        py = sys.executable

    env = dict(os.environ)
    env.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    cmd = [
        py,
        os.path.join(u_dir, "run.py"),
        "--input",
        os.path.abspath(input_path),
        "--output",
        os.path.abspath(out_path),
        "--device",
        device,
    ]
    proc = subprocess.run(cmd, cwd=u_dir, env=env, capture_output=True, text=True, timeout=600)
    if proc.returncode != 0 or not os.path.exists(out_path):
        raise RuntimeError(f"UniRig failed (code {proc.returncode}): {(proc.stderr or proc.stdout)[-400:]}")
    return {"backend": "unirig", "device": device, "out": out_path}
