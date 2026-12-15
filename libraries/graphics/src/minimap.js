/**
 * lens-graphics/minimap.js: an open-world minimap HUD, for three.js r160 and later (pure DOM + 2D canvas: it never renders the 3D scene again).
 *
 * One call paints a top-down shaded relief map of the terrain ONCE (hillshade, sea by depth, beaches, grass, forest stipple, rock, snow, contour lines,
 * coastline, rivers/roads as paths), then shows it as a round or square HUD in a screen corner: the map turns so the player faces up (or stays
 * north-up), with the player arrow and view cone, a compass bezel with N/E/S/W, the heading in degrees, and markers that cling to the rim when far away.
 *
 *   import { createTerrain } from 'lens-graphics/terrain.js';
 *   import { createMinimap } from 'lens-graphics/minimap.js';
 *   const terrain = createTerrain({ renderer, scene, camera });
 *   const map = createMinimap({ terrain });                          // or { height: (x, z) => y, size: 5000 }
 *   const goal = map.addMarker({ x: 400, z: -900, color: '#ffcc33', label: 'Tower' });
 *   // every frame:
 *   map.update(player.position, camera);                             // or map.update(rider.position, rider) (a lens mover: its heading, 0 = +Z, is turned for you)
 *   // a bare NUMBER is a compass bearing: 0 = north (-Z), PI/2 = east (+X): NOT a lens heading (0 = +Z); for one pass the mover, or Math.PI - heading
 *
 * Options (all optional except a height source): terrain (from createTerrain: its height, moisture, biomes, sea level and size are used) or
 * heightfield (from createHeightfield) or height ((x, z) => y), size (metres the map covers, terrain.size or 5000), center ([x, z] of the map, [0, 0]),
 * pixels (resolution of the painted map, 512), seaLevel (terrain's or 0), snowLine (terrain's or none), contour (metres between contour lines, 20; 0 = off),
 * rivers ([[[x, z], ...], ...] paths painted as rivers), corner ('top-right' | 'top-left' | 'bottom-right' | 'bottom-left', 'top-right'),
 * shape ('round' | 'square', 'round'), diameter (CSS px of the HUD, 190), margin (CSS px from the corner, 18), range (metres across the HUD, size/5),
 * rotate (true: player faces up; false: north up and the arrow turns), viewCone (true), arrow (true: the player arrow and the heading readout; false for
 * strategy / builder maps with no player: pass a fixed centre to update() and range = size to show the whole map), parent (DOM element: the map mounts there in normal flow, no fixed
 * position or z-index, e.g. createMinimap({ terrain, parent: ui.hud.slot('top-right') }); without it, fixed in `corner` of document.body. Moved into another
 * element later (ui.hud.add('top-right', map.element)), it drops the fixed position by itself).
 * Returned: { element (the HUD div), canvas (the painted map), ready (Promise: resolved once the full-resolution map is painted; a quick preview shows
 * at once), update(position, camera | mover (anything with a lens `heading`: 0 = +Z) | compass bearing (0 = -Z)), addMarker({ x, z, color?, label?, shape?: 'dot' | 'diamond' | 'flag', size? }) -> { set(x, z), remove() },
 * addPath(points, { color?, width? (metres) }) (roads, rivers), setRange(metres), setVisible(bool), dispose() }.
 *
 * API: createMinimap({ terrain | height: (x, z) => y, size, center, rivers, corner, shape, diameter, range, rotate }) ->
 *   { element, canvas, ready (Promise), update(position, camera | mover with a heading | bearing), addMarker({ x, z, color, label, shape: 'dot' | 'diamond' | 'flag', size }) -> { set(x, z), remove() },
 *   addPath(points, { color, width }), setRange(metres), setVisible(bool), dispose() }
 */
import * as THREE from 'three';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix3 = (o, a, b, t) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; };
const hexRGB = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const PAL = { deep: hexRGB(0x0e2c4a), shallow: hexRGB(0x3b9fb0), sand: hexRGB(0xdcc99b), grass: hexRGB(0x78924c), dry: hexRGB(0xa49a62), forest: hexRGB(0x3c5a30),
  rock: hexRGB(0x8d8274), snow: hexRGB(0xf3f4f6) };

export function createMinimap(opts = {}) {
  const o = { center: [0, 0], pixels: 512, contour: 20, rivers: [], corner: 'top-right', shape: 'round', diameter: 190, margin: 18, rotate: true, viewCone: true, ...opts };
  const hf = o.heightfield || (o.terrain && o.terrain.heightfield) || null;
  const heightAt = o.height || (o.terrain && o.terrain.heightAt) || (hf && hf.heightAt);
  if (!heightAt) throw new Error('createMinimap needs { terrain } or { heightfield } or { height: (x, z) => y }');
  const size = o.size ?? (o.terrain && o.terrain.size) ?? (hf && hf.size) ?? 5000;
  const sea = o.seaLevel ?? (o.terrain && o.terrain.seaLevel) ?? (hf && hf.seaLevel) ?? 0;
  const snow = o.snowLine ?? (hf && hf.snowLine) ?? Infinity;
  let range = o.range ?? size / 5;
  const x0 = o.center[0] - size / 2, z0 = o.center[1] - size / 2;
  const sampleOut = {}; let dirty = true;
  const sample = hf && hf.sample && !o.height ? (x, z) => { hf.sample(x, z, sampleOut); return sampleOut; } : (x, z) => { sampleOut.height = heightAt(x, z); sampleOut.moisture = 0.4; return sampleOut; };

  // ---- painting: heights (and moisture) on a grid, then colour, relief, contours and coast in one pass
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = o.pixels;
  const ctx = canvas.getContext('2d');
  const paths = o.rivers.map((p) => ({ points: p, color: 'rgba(70,150,200,0.95)', width: 14 }));
  function paint(R, H, M) {
    const img = ctx.createImageData(R, R); const d = img.data; const step = size / R; const c = [0, 0, 0], t = [0, 0, 0], w = [0, 0, 0];
    const L = [-0.55, 0.62, -0.55]; const ll = Math.hypot(...L); L[0] /= ll; L[1] /= ll; L[2] /= ll; // light from the north-west, as on paper maps
    const ci = o.contour > 0 ? o.contour * Math.max(1, Math.round(size / R / 6)) : 0;
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const k = j * R + i, h = H[k];
      const hl = H[j * R + Math.max(i - 1, 0)], hr = H[j * R + Math.min(i + 1, R - 1)], hu = H[Math.max(j - 1, 0) * R + i], hd = H[Math.min(j + 1, R - 1) * R + i];
      const nx = (hl - hr) / (2 * step), nz = (hu - hd) / (2 * step); const nl = Math.hypot(nx, 1, nz);
      const slope = Math.acos(1 / nl) / (Math.PI / 2);
      // iso-lines (coast, contours) drawn by distance in pixels = height difference / slope: anti-aliased at any zoom
      const g = Math.max(Math.hypot(nx, nz), 1e-4) * step, coast = (h - sea) / g;
      const depth = Math.max(sea - h, 0); mix3(w, PAL.shallow, PAL.deep, 1 - Math.exp(-depth / 16));
      const surf = (1 - smooth(0.5, 2.2, -coast)) * (1 - smooth(1, 4, depth)); w[0] += (228 - w[0]) * surf; w[1] += (236 - w[1]) * surf; w[2] += (232 - w[2]) * surf;
      const m = M[k], hh = Math.max(h - sea, 0);
      mix3(c, PAL.grass, PAL.dry, smooth(0.15, 0.6, hh / Math.max(1, (isFinite(snow) ? snow - sea : 400)) + (0.45 - m)));
      const fw = smooth(0.45, 0.62, m); if (fw > 0) { mix3(t, c, PAL.forest, fw); c[0] = t[0]; c[1] = t[1]; c[2] = t[2];
        if (fw > 0.5 && ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0) % 5 === 0) { c[0] *= 0.72; c[1] *= 0.72; c[2] *= 0.72; } } // canopy stipple
      mix3(c, c, PAL.sand, 1 - smooth(1.2, 3.2, hh + slope * 10));
      mix3(c, c, PAL.rock, smooth(0.36, 0.52, slope));
      if (isFinite(snow)) mix3(c, c, PAL.snow, smooth(snow - 12, snow + 12, h) * (1 - smooth(0.4, 0.55, slope)));
      const shade = Math.max(0, (nx * L[0] + L[1] + nz * L[2]) / nl); let k2 = 0.5 + 0.75 * shade;
      if (ci && hh > ci * 0.5) { const lv = Math.round(hh / ci), line = 1 - smooth(0.25, 0.9, Math.abs(hh - lv * ci) / g); k2 *= 1 - line * (lv % 5 === 0 ? 0.38 : 0.2); }
      k2 *= 1 - 0.45 * (1 - smooth(0.3, 1.4, coast));                                    // coastline ink
      c[0] *= k2; c[1] *= k2; c[2] *= k2;
      mix3(c, w, c, smooth(-0.5, 0.5, coast));
      d[k * 4] = Math.min(255, c[0]); d[k * 4 + 1] = Math.min(255, c[1]); d[k * 4 + 2] = Math.min(255, c[2]); d[k * 4 + 3] = 255;
    }
    if (R === canvas.width) ctx.putImageData(img, 0, 0);
    else { const tmp = document.createElement('canvas'); tmp.width = tmp.height = R; tmp.getContext('2d').putImageData(img, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height); }
    for (const p of paths) drawPath(p);
    dirty = true;
  }
  function drawPath({ points, color, width }) {
    if (!points || points.length < 2) return;
    const s = canvas.width / size; ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.2, width * s); ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); points.forEach((p, i) => { const X = ((p[0] ?? p.x) - x0) * s, Y = ((p[1] ?? p.z) - z0) * s; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.stroke(); ctx.restore();
  }
  function grid(R, H, M, j0, j1) {
    const step = size / R;
    for (let j = j0; j < j1; j++) for (let i = 0; i < R; i++) { const s = sample(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step); H[j * R + i] = s.height; M[j * R + i] = s.moisture ?? 0.4; }
  }
  // a quick preview now, the full map in slices that never block a frame for long
  const PR = Math.min(128, o.pixels); const pH = new Float32Array(PR * PR), pM = new Float32Array(PR * PR); grid(PR, pH, pM, 0, PR); paint(PR, pH, pM);
  let cancelled = false;
  const ready = new Promise((resolve) => {
    const R = o.pixels; if (R <= PR) return resolve();
    const H = new Float32Array(R * R), M = new Float32Array(R * R); let row = 0;
    const work = () => {
      if (cancelled) return resolve();
      const end = performance.now() + 8;
      while (row < R && performance.now() < end) { grid(R, H, M, row, row + 1); row++; }
      if (row < R) setTimeout(work, 0); else { paint(R, H, M); resolve(); }
    };
    setTimeout(work, 0);
  });

  // ---- the HUD
  const D = o.diameter, dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const el = document.createElement('div'); el.className = 'lens-minimap';
  const [vy, vx] = o.corner.split('-');
  Object.assign(el.style, { width: D + 'px', height: D + 22 + 'px', pointerEvents: 'none', userSelect: 'none', font: '600 11px system-ui, sans-serif' });
  const floating = (on) => Object.assign(el.style, on ? { position: 'fixed', [vy]: o.margin + 'px', [vx]: o.margin + 'px', zIndex: 20 } : { position: 'relative', [vy]: '', [vx]: '', zIndex: '' });
  floating(!o.parent); let mountedIn = o.parent || document.body;     // in a parent (a HUD slot): normal flow, the slot places it
  const view = document.createElement('canvas'); view.width = view.height = Math.round((D) * dpr); Object.assign(view.style, { width: D + 'px', height: D + 'px', display: 'block',
    borderRadius: o.shape === 'round' ? '50%' : '14px', boxShadow: '0 6px 22px rgba(0,0,0,0.45), 0 0 0 1px rgba(0,0,0,0.5)' });
  const hud = document.createElement('div'); Object.assign(hud.style, { margin: '6px auto 0', width: 'max-content', padding: '2px 9px', borderRadius: '9px', background: 'rgba(10,14,20,0.62)',
    color: '#e8edf2', letterSpacing: '0.06em', fontVariantNumeric: 'tabular-nums', backdropFilter: 'blur(4px)' });
  el.append(view, hud); (o.parent || document.body).appendChild(el);
  const vc = view.getContext('2d');

  const markers = new Set(), labels = []; const last = { x: NaN, z: NaN, h: NaN };
  const dir = new THREE.Vector3();
  const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  function draw(px, pz, heading) {
    const W = view.width, r = W / 2, ring = o.shape === 'round' ? 15 * dpr : 0, inner = r - ring * 0.15;
    const s = (W - ring * 0.3) / range;                  // canvas px per metre
    vc.setTransform(1, 0, 0, 1, 0, 0); vc.clearRect(0, 0, W, W);
    vc.save();
    vc.beginPath(); if (o.shape === 'round') vc.arc(r, r, inner, 0, Math.PI * 2); else vc.rect(0, 0, W, W); vc.clip();
    vc.fillStyle = `rgb(${PAL.deep.join(',')})`; vc.fillRect(0, 0, W, W);
    vc.translate(r, r); const rot = o.rotate ? -heading : 0; vc.rotate(rot); vc.scale(s, s); vc.translate(-px, -pz);
    vc.imageSmoothingEnabled = true; vc.drawImage(canvas, x0, z0, size, size);
    vc.restore();
    // view cone
    const toScreen = (x, z) => { const dx = (x - px) * s, dz = (z - pz) * s; const c = Math.cos(rot), sn = Math.sin(rot); return [r + dx * c - dz * sn, r + dx * sn + dz * c]; };
    const fwd = o.rotate ? 0 : heading;
    if (o.viewCone) {
      vc.save(); vc.beginPath(); if (o.shape === 'round') vc.arc(r, r, inner, 0, Math.PI * 2); else vc.rect(0, 0, W, W); vc.clip();
      const g = vc.createRadialGradient(r, r, 0, r, r, r * 0.75); g.addColorStop(0, 'rgba(255,255,255,0.32)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      vc.fillStyle = g; vc.beginPath(); vc.moveTo(r, r); vc.arc(r, r, r * 0.75, fwd - Math.PI / 2 - 0.5, fwd - Math.PI / 2 + 0.5); vc.closePath(); vc.fill(); vc.restore();
    }
    // markers: inside the map, or pinned to the rim
    for (const m of markers) {
      let [X, Y] = toScreen(m.x, m.z); const dx = X - r, dy = Y - r, dd = Math.hypot(dx, dy), lim = (o.shape === 'round' ? r - ring : r) - 9 * dpr;
      const out = o.shape === 'round' ? dd > lim : Math.max(Math.abs(dx), Math.abs(dy)) > lim;
      if (out) { const k = o.shape === 'round' ? lim / dd : lim / Math.max(Math.abs(dx), Math.abs(dy)); X = r + dx * k; Y = r + dy * k; }
      const z = (m.size || 7) * dpr * (out ? 0.8 : 1);
      vc.save(); vc.translate(X, Y); vc.fillStyle = m.color || '#ffcc33'; vc.strokeStyle = 'rgba(0,0,0,0.75)'; vc.lineWidth = 1.5 * dpr;
      vc.beginPath();
      if (m.shape === 'diamond') { vc.moveTo(0, -z); vc.lineTo(z, 0); vc.lineTo(0, z); vc.lineTo(-z, 0); vc.closePath(); }
      else if (m.shape === 'flag') { vc.moveTo(-z * 0.4, z); vc.lineTo(-z * 0.4, -z); vc.lineTo(z, -z * 0.55); vc.lineTo(-z * 0.4, -z * 0.1); }
      else vc.arc(0, 0, z * 0.75, 0, Math.PI * 2);
      vc.fill(); vc.stroke();
      vc.restore();
      if (m.label && !out) labels.push(X, Y, z, m);
    }
    // the player arrow (arrow: false leaves it out: strategy and builder maps have no player)
    const a = 9 * dpr;
    if (o.arrow !== false) { vc.save(); vc.translate(r, r); vc.rotate(fwd);
    vc.beginPath(); vc.moveTo(0, -a * 1.25); vc.lineTo(a * 0.85, a); vc.lineTo(0, a * 0.45); vc.lineTo(-a * 0.85, a); vc.closePath();
    vc.shadowColor = 'rgba(0,0,0,0.6)'; vc.shadowBlur = 4 * dpr; vc.fillStyle = '#fff'; vc.fill(); vc.shadowBlur = 0; vc.lineWidth = 1.5 * dpr; vc.strokeStyle = '#1b2430'; vc.stroke(); vc.restore(); }
    // marker labels last, above the arrow: on the marker's far side from the centre, pushed clear of the arrow's circle when they would cross it
    vc.font = `600 ${10 * dpr}px system-ui, sans-serif`; vc.textAlign = 'center'; vc.lineWidth = 3 * dpr; vc.strokeStyle = 'rgba(0,0,0,0.7)'; vc.fillStyle = '#fff';
    const clear = a * 1.6, th = 10 * dpr;
    for (let i = 0; i < labels.length; i += 4) {
      const X = labels[i], Y = labels[i + 1], z = labels[i + 2], text = labels[i + 3].label, half = vc.measureText(text).width / 2;
      let below = Y > r, base = below ? Y + z + th : Y - z - 4 * dpr;          // text baseline (alphabetic): the box is [base - th, base]
      if (Math.abs(X - r) < half + clear && base > r - clear && base - th < r + clear) base = below ? Math.max(base, r + clear + th) : Math.min(base, r - clear);
      vc.strokeText(text, X, base); vc.fillText(text, X, base);
    }
    labels.length = 0;
    // compass bezel
    if (o.shape === 'round') {
      vc.save(); vc.beginPath(); vc.arc(r, r, r - 0.5, 0, Math.PI * 2); vc.arc(r, r, r - ring, 0, Math.PI * 2, true);
      vc.fillStyle = 'rgba(12,16,22,0.78)'; vc.fill('evenodd');
      vc.strokeStyle = 'rgba(255,255,255,0.25)'; vc.lineWidth = 1 * dpr; vc.beginPath(); vc.arc(r, r, r - ring, 0, Math.PI * 2); vc.stroke();
      for (let t = 0; t < 72; t++) { const ang = t / 72 * Math.PI * 2 + rot; const big = t % 9 === 0; const r1 = r - ring + 1.5 * dpr, r2 = r1 + (big ? 5 : 2.5) * dpr;
        vc.strokeStyle = big ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.3)'; vc.beginPath(); vc.moveTo(r + Math.sin(ang) * r1, r - Math.cos(ang) * r1); vc.lineTo(r + Math.sin(ang) * r2, r - Math.cos(ang) * r2); vc.stroke(); }
      vc.font = `700 ${10 * dpr}px system-ui, sans-serif`; vc.textAlign = 'center'; vc.textBaseline = 'middle';
      ['N', 'E', 'S', 'W'].forEach((l, q) => { const ang = q * Math.PI / 2 + rot, rr = r - ring / 2 - 0.5 * dpr; vc.fillStyle = l === 'N' ? '#ff5a4a' : 'rgba(255,255,255,0.85)'; vc.fillText(l, r + Math.sin(ang) * rr, r - Math.cos(ang) * rr); });
      vc.restore();
    } else {
      const ang = rot; vc.font = `700 ${11 * dpr}px system-ui, sans-serif`; vc.textAlign = 'center'; vc.textBaseline = 'middle'; const rr = r - 10 * dpr;
      vc.fillStyle = '#ff5a4a'; vc.fillText('N', r + Math.sin(ang) * rr, r - Math.cos(ang) * rr);
      vc.strokeStyle = 'rgba(255,255,255,0.35)'; vc.lineWidth = 2 * dpr; vc.strokeRect(1, 1, W - 2, W - 2);
    }
    const deg = Math.round(((heading * 180 / Math.PI) % 360 + 360) % 360);
    if (o.arrow === false) hud.style.display = 'none'; else hud.textContent = `${DIRS[Math.round(deg / 45) % 8]}  ${String(deg).padStart(3, '0')}°`;
  }

  const api = {
    element: el, canvas, ready,
    /** Every frame (cheap: redraws only when something moved): position as Vector3, {x, z} or [x, z]; heading in radians (0 = north, -Z) or a camera / Object3D. */
    update(position, heading = 0) {
      if (el.parentNode !== mountedIn && el.parentNode) { mountedIn = el.parentNode; floating(mountedIn === document.body); }   // moved by the page
      const px = position.x ?? position[0], pz = position.z ?? position[1];
      if (heading && heading.getWorldDirection) { heading.getWorldDirection(dir); heading = Math.atan2(dir.x, -dir.z); }
      // a lens mover (slide.js rider, figure, character, vehicle: heading 0 faces +Z, growing toward +X) -> the map's compass bearing (0 = north = -Z): bearing = PI - heading
      else if (heading && typeof heading === 'object' && Number.isFinite(heading.heading)) heading = Math.PI - heading.heading;
      if (!Number.isFinite(heading)) heading = 0;
      if (!dirty && Math.abs(px - last.x) < 0.05 && Math.abs(pz - last.z) < 0.05 && Math.abs(heading - last.h) < 0.002) return;
      last.x = px; last.z = pz; last.h = heading; dirty = false; draw(px, pz, heading);
    },
    addMarker({ x = 0, z = 0, color, label, shape = 'dot', size } = {}) {
      const m = { x, z, color, label, shape, size, set(nx, nz) { m.x = nx; m.z = nz; dirty = true; return m; }, remove() { markers.delete(m); dirty = true; } };
      markers.add(m); dirty = true; return m;
    },
    addPath(points, { color = 'rgba(70,150,200,0.95)', width = 14 } = {}) { const p = { points, color, width }; paths.push(p); drawPath(p); dirty = true; return p; },
    setRange(m) { range = m; dirty = true; },
    setVisible(v) { el.style.display = v ? '' : 'none'; },
    dispose() { cancelled = true; el.remove(); markers.clear(); },
  };
  return api;
}
