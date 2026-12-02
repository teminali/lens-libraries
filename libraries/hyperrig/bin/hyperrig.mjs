#!/usr/bin/env node
/**
 * Lens HyperRig CLI — Pixar-clean mesh subdivision/smoothing, Geodesic Heat-Diffusion
 * Sparse Laplacian Auto-Rigging, and optional MIT UniRig neural rigging backend.
 *
 * Usage:
 *   node bin/hyperrig.mjs <input.glb|obj> --out <output.glb> [--plan auto|biped|quadruped|winged|custom] [--subdiv 1] [--smooth 4] [--height 1.8]
 *   node bin/hyperrig.mjs --status
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const engineScript = path.resolve(__dirname, '..', 'engine', 'hyperrig.py');
const py = process.env.LENS_PYTHON || 'python3';

const res = spawnSync(py, [engineScript, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env,
});
process.exit(res.status ?? 1);
