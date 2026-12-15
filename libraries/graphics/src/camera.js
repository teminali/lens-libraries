/**
 * lens-graphics/camera.js: a third-person follow camera for a hero or a vehicle, for three.js r160 and later.
 *
 * One call gives an orbit-follow camera: drag the mouse (or touch) to orbit, wheel to zoom, optional pointer lock, smooth damping on everything, never under
 * the ground (it pulls in when a hill is between it and the target), never inside its target (it keeps out of the target's own bounds, a jeep's whole body,
 * and rises over it when a hill or wall behind leaves no room), never inside a wall or trunk of a collision `world` (it pulls in quickly when one is between
 * it and the target, at once if it would otherwise sit inside it, and eases back out; trunks thinner than thinOccluder only nudge it sideways), swings back behind a moving vehicle when you
 * let go of the mouse, widens its view with speed, and shakes on hard landings and crashes (it reads `impact` from lens-graphics characters and vehicles)
 * or when you call shake(). Zoom changes only the distance: the pitch stays the one you dragged to, within minPitch..maxPitch, so the target stays in frame.
 * Foliage leaves are not solid (only trunks are in a world), so leaves between the camera and the hero never yank the camera into the hero's face.
 * When the target is a lens character sitting in a vehicle, it follows the vehicle and backs off to the vehicle's distance by itself.
 *
 *   import { createFollowCamera } from 'lens-graphics/camera.js';
 *   const cam = createFollowCamera({ camera, target: hero, heightAt, world, dom: renderer.domElement });   // world: lens-graphics/collide.js
 *   // every frame, after the target has moved:
 *   cam.update(dt);
 *   cam.shake(0.6);                    // an explosion nearby (0..1)
 *   cam.target = jeep;                 // follow something else; the move is smoothed
 *   post.setFocus(cam);                // lens-graphics/post.js reads cam.focusDistance (metres, camera to the target's look point) to keep the hero sharp
 *
 * Options (all optional except camera and target): target (anything with a `position`; uses its `heading`, `speed`, `cameraHeight`, `cameraDistance`,
 * `impact`, `isVehicle`, and `vehicle` when it is driving), heightAt ((x, z) => y: keeps the camera above that ground), dom (window: where the mouse is
 * read; pass renderer.domElement), world (null: a createCollisionWorld() whose walls, rocks and trunks the camera stays out of), probe (0.25 m: the
 * camera's own radius kept clear of walls and of the target), thinOccluder (0.4 m: obstacles thinner than this crossing the view don't pull the camera in),
 * distance (5.5 m, or the target's cameraDistance), minDistance (1.5), maxDistance (40), height (1.5 m above the target's
 * position, or its cameraHeight), yaw (behind the target), pitch (0.32 rad, looking down), minPitch (-0.5), maxPitch (1.2; it goes up to 1.4 only to get out
 * of a spot where nothing lower has room), sensitivity (0.005 rad per
 * pixel), pointerLock (false: drag to orbit; true: click locks the pointer and the mouse orbits freely), damping (12: how tightly it follows),
 * recenter ('vehicle': swing behind vehicles when moving; 'always'; false), recenterDelay (1.2 s after the mouse stops), clearance (0.5 m above the
 * ground), speedFov (8: degrees added at top speed, 0 for none), shakeOnImpact (true).
 * The target's bounds: its `bounds` (a Box3 in its object's frame) when it has one, else measured once from the meshes of its `object` (or itself when it is
 * an Object3D).
 * Returned: { camera, target, recenter, yaw, pitch, distance (zoom factor 1 = default), focus (Vector3 looked at), focusDistance (m, camera to focus),
 * blocked (true while a wall, trunk or the ground holds it closer than it wants), update(dt), shake(amount), dispose() }.
 *
 * API: createFollowCamera({ camera, target (required: anything with a position; its heading, speed are used), heightAt, dom: renderer.domElement, world (stays out of its walls),
 *   distance, height, recenter }) -> cam (shell.follow(target, opts) makes one: shell.cam)
 *   cam: { camera, target, yaw, pitch, distance, focus (Vector3), focusDistance, blocked, update(dt) (every frame), shake(amount), dispose() }
 */
import * as THREE from 'three';

export function createFollowCamera(opts = {}) {
  const o = {
    dom: typeof window !== 'undefined' ? window : null, distance: 5.5, minDistance: 1.5, maxDistance: 40, height: 1.5, yaw: null, pitch: 0.32, minPitch: -0.5,
    maxPitch: 1.2, world: null, probe: 0.25, thinOccluder: 0.4, sensitivity: 0.005, pointerLock: false, damping: 12, recenter: 'vehicle', recenterDelay: 1.2, clearance: 0.5, speedFov: 8, shakeOnImpact: true, ...opts,
  };
  const { camera } = o;
  if (!camera || !o.target) throw new Error('createFollowCamera needs { camera, target }');
  const baseFov = camera.fov || 60;
  const follow = () => { const t = api.target; return (t && t.vehicle) || t; };    // a seated driver: follow the vehicle
  const t0 = o.target.vehicle || o.target;

  const api = {
    camera, target: o.target, recenter: o.recenter, yaw: o.yaw ?? (t0.heading || 0) + Math.PI, pitch: o.pitch, distance: 1, focus: new THREE.Vector3(),
    focusDistance: 0, blocked: false, update, shake, dispose,
  };
  let idle = 99, trauma = 0, curDist = (t0.cameraDistance || o.distance), shakeT = 0, last = t0, pitchEff = o.pitch, started = false;
  const blockedPitch = Math.max(o.maxPitch, 1.4);
  api.focus.copy(t0.position); api.focus.y += t0.cameraHeight ?? o.height;

  // ---- mouse / touch: drag (or pointer lock) to orbit, wheel to zoom ------------------------------------------------------------------------------
  const el = o.dom; let dragging = false, px = 0, py = 0;
  const locked = () => typeof document !== 'undefined' && document.pointerLockElement && (document.pointerLockElement === el || el === window);
  const orbit = (dx, dy) => { api.yaw -= dx * o.sensitivity; api.pitch = THREE.MathUtils.clamp(api.pitch + dy * o.sensitivity, o.minPitch, o.maxPitch); idle = 0; };
  const down = e => {
    if (e.button !== undefined && e.button > 2) return;
    if (o.pointerLock && el && !locked()) { (el === window ? document.body : el).requestPointerLock?.()?.catch?.(() => {}); return; } // a refused lock (just after Esc, a headless page) rejects: not a page error
    dragging = true; px = e.clientX; py = e.clientY;
  };
  const move = e => {
    if (locked()) orbit(e.movementX || 0, e.movementY || 0);
    else if (dragging) { orbit(e.clientX - px, e.clientY - py); px = e.clientX; py = e.clientY; }
  };
  const up = () => { dragging = false; };
  const wheel = e => { api.distance = THREE.MathUtils.clamp(api.distance * Math.exp(e.deltaY * 0.001), o.minDistance / o.distance, o.maxDistance / o.distance); idle = Math.min(idle, o.recenterDelay * 0.5); };
  const win = typeof window !== 'undefined' ? window : null;
  if (el) { el.addEventListener('pointerdown', down); el.addEventListener('wheel', wheel, { passive: true }); }
  if (win) { win.addEventListener('pointermove', move); win.addEventListener('pointerup', up); win.addEventListener('pointercancel', up); }

  const desired = new THREE.Vector3(), offset = new THREE.Vector3(), probe = new THREE.Vector3(), look = new THREE.Vector3();
  function groundAt(x, z) { return o.heightAt ? o.heightAt(x, z) : -Infinity; }
  // how far the camera can go from the focus at this pitch before the ground or something solid (and thick) is in the way; sets `offset`
  const thick = s => s.thickness >= o.thinOccluder;
  function freeAt(pitch, want) {
    offset.set(Math.sin(api.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(api.yaw) * Math.cos(pitch));
    let free = want;
    if (o.heightAt) for (let i = 1; i <= 12; i++) {
      const d = (want * i) / 12; probe.copy(api.focus).addScaledVector(offset, d);
      if (probe.y < groundAt(probe.x, probe.z) + o.clearance) { free = (want * (i - 1)) / 12; break; }
    }
    if (o.world) { const hit = o.world.raycast(api.focus, offset, free, { radius: o.probe, ground: false, filter: thick }); if (hit) free = Math.min(free, hit.distance); }
    return free;
  }
  // the least distance along this pitch that keeps the camera (a ball of radius probe) out of the target's bounds
  const boundsCache = new WeakMap(), inv = new THREE.Matrix4(), rel = new THREE.Matrix4(), lo = new THREE.Vector3(), ld = new THREE.Vector3(), bb = new THREE.Box3();
  function boundsOf(t) {
    const obj = t.object || (t.isObject3D ? t : null); if (!obj) return null;
    let b = boundsCache.get(obj);
    if (!b) {
      b = t.bounds ? t.bounds.clone() : new THREE.Box3();
      if (!t.bounds) {
        obj.updateWorldMatrix(true, true); inv.copy(obj.matrixWorld).invert();
        obj.traverse(m => { if (!m.isMesh || !m.geometry || m.isInstancedMesh) return; if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); bb.copy(m.geometry.boundingBox).applyMatrix4(rel.multiplyMatrices(inv, m.matrixWorld)); b.union(bb); });
      }
      boundsCache.set(obj, b);
    }
    return b.isEmpty() ? null : { b, obj };
  }
  function needAt(t, pitch) {
    const tb = boundsOf(t); let need = o.minDistance;
    if (!tb) return need;
    const { b, obj } = tb; obj.updateWorldMatrix(true, false); inv.copy(obj.matrixWorld).invert();
    const sc = obj.matrixWorld.getMaxScaleOnAxis() || 1, pad = o.probe / sc;
    ld.set(Math.sin(api.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(api.yaw) * Math.cos(pitch)).add(api.focus).applyMatrix4(inv);
    lo.copy(api.focus).applyMatrix4(inv); ld.sub(lo);                                   // the ray in the object's frame, t still in metres
    let t0 = -Infinity, t1 = Infinity;
    for (const ax of ['x', 'y', 'z']) {
      const mn = b.min[ax] - pad, mx = b.max[ax] + pad;
      if (Math.abs(ld[ax]) < 1e-9) { if (lo[ax] < mn || lo[ax] > mx) return need; continue; }
      let a = (mn - lo[ax]) / ld[ax], c = (mx - lo[ax]) / ld[ax]; if (a > c) { const s = a; a = c; c = s; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) return need;
    }
    return t1 > 0 ? Math.max(need, t1) : need;
  }

  function update(dt) {
    dt = Math.min(dt, 0.1);
    const t = follow(); if (!t) return;
    idle += dt;
    if (t !== last) { idle = Math.min(idle, o.recenterDelay * 0.6); last = t; }          // a new target (got into a vehicle): let it settle behind
    const speed = Math.abs(t.speed || 0), isVeh = !!t.isVehicle;

    // where to look: the target, a little above, followed with damping
    desired.copy(t.position); desired.y += t.cameraHeight ?? o.height;
    const k = 1 - Math.exp(-o.damping * dt);
    api.focus.lerp(desired, k);
    if (api.focus.distanceToSquared(desired) > 400) api.focus.copy(desired);          // teleported: jump, don't fly

    // swing back behind a moving vehicle (or anything, with recenter 'always') once the mouse has been still a moment
    const doRecenter = api.recenter === 'always' || (api.recenter === 'vehicle' && isVeh);
    if (doRecenter && idle > o.recenterDelay && speed > 1.5 && t.heading !== undefined) {
      const behind = (t.speed < -1 ? t.heading : t.heading + Math.PI);
      let d = (behind - api.yaw) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      api.yaw += d * (1 - Math.exp(-dt * 2.2 * THREE.MathUtils.clamp(speed / 8, 0.3, 1)));
      if (isVeh) api.pitch += (0.26 - api.pitch) * (1 - Math.exp(-dt * 0.8));
    }

    // distance: the target's preferred one times the zoom; pulled in where the ground or a solid thing blocks the view, never inside the target. When even
    // the target's own bounds don't fit (a bank or a wall right behind it), the camera rises over it instead of sinking into it.
    const want = (t.cameraDistance || o.distance) * api.distance * (1 + (isVeh ? THREE.MathUtils.clamp(speed / 40, 0, 0.25) : 0));
    let p = api.pitch;
    if (freeAt(p, want) < needAt(t, p)) {
      p = blockedPitch;
      for (let i = 1; i <= 8; i++) { const pi = api.pitch + ((blockedPitch - api.pitch) * i) / 8; if (freeAt(pi, want) >= needAt(t, pi)) { p = pi; break; } }
    }
    if (!started) pitchEff = p; else pitchEff += (p - pitchEff) * (1 - Math.exp(-(p > pitchEff ? 10 : 2.5) * dt));   // up fast, back down gently
    const free = freeAt(pitchEff, want), need = needAt(t, pitchEff);                  // freeAt leaves `offset` pointing along pitchEff
    const goal = Math.max(Math.min(want, free), need);
    curDist = started ? curDist + (goal - curDist) * (1 - Math.exp(-(goal < curDist ? 18 : 3) * dt)) : goal;   // in fast, out slowly
    if (curDist < need) curDist = need;                                               // never into the target
    if (o.world && curDist > free && free >= need) {                                  // never inside a wall while it pulls in: snap to it
      probe.copy(api.focus).addScaledVector(offset, curDist); probe.y -= o.probe;
      if (o.world.resolveCircle(probe, o.probe, o.probe * 2, { step: 0, filter: thick }).hit) curDist = free;
    }
    api.blocked = free < want - 0.05;
    camera.position.copy(api.focus).addScaledVector(offset, curDist);
    if (o.world) {                                                                    // thin trunks: slide around them, never sit inside one
      probe.set(camera.position.x, camera.position.y - o.probe, camera.position.z);
      if (o.world.resolveCircle(probe, o.probe, o.probe * 2, { step: 0 }).hit) { camera.position.x = probe.x; camera.position.z = probe.z; }
    }
    const gy = groundAt(camera.position.x, camera.position.z) + o.clearance;
    if (camera.position.y < gy) camera.position.y = gy;

    // shake: from impacts (landings, crashes) and calls to shake(); smooth noise, fades out
    if (o.shakeOnImpact && t.impact > 0) shake(THREE.MathUtils.clamp(t.impact / 14, 0.15, 1));
    trauma = Math.max(0, trauma - dt * 1.4); shakeT += dt;
    look.copy(api.focus);
    if (trauma > 0) {
      const s = trauma * trauma, n = (a, b) => Math.sin(shakeT * a + b) * 0.6 + Math.sin(shakeT * a * 2.3 + b * 1.7) * 0.4;
      camera.position.x += n(31, 1) * s * 0.25; camera.position.y += n(37, 2) * s * 0.25; camera.position.z += n(29, 3) * s * 0.25;
      look.x += n(23, 4) * s * 0.15; look.y += n(27, 5) * s * 0.15;
    }
    camera.lookAt(look);
    started = true;
    api.focusDistance = camera.position.distanceTo(api.focus);
    if (o.speedFov && camera.isPerspectiveCamera) {
      const fov = baseFov + (isVeh ? THREE.MathUtils.smoothstep(speed, 8, 35) * o.speedFov : 0);
      if (Math.abs(fov - camera.fov) > 0.01) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-3 * dt)); camera.updateProjectionMatrix(); }
    }
  }
  function shake(amount = 0.5) { trauma = Math.min(1, Math.max(trauma, amount)); }
  function dispose() {
    if (el) { el.removeEventListener('pointerdown', down); el.removeEventListener('wheel', wheel); }
    if (win) { win.removeEventListener('pointermove', move); win.removeEventListener('pointerup', up); win.removeEventListener('pointercancel', up); }
  }
  update(1);                                                                          // start in place, not flying in
  return api;
}
