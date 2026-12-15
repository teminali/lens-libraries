/**
 * lens-graphics/recorder.js: render any lens-graphics scene or game to a video file (MP4 H.264, WebM VP9 / VP8, or a zipped PNG sequence), offline and frame-exact.
 *
 * OFFLINE, NOT SCREEN CAPTURE: the recorder owns the clock. It calls your render(t, dt) once per frame (or per motion-blur sub-frame) at exact times
 * t = start + frame / fps, waits for it to draw, copies the canvas, and encodes; a slow laptop renders a 4K 60 fps film correctly, just slower. While it records,
 * the page's clock is the recorder's: performance.now(), Date.now() and requestAnimationFrame are virtual (the page's own live loop pauses and resumes after;
 * parts that budget work with performance.now(), like terrain / foliage streaming, become deterministic). Supersampling renders at N x and averages down in linear
 * light; motion blur averages sub-frames over a shutter angle (opening at the frame's time); the 8-bit result is dithered. MP4 and WebM are muxed by this file (no dependency, no network):
 * MP4 = ftyp + moov (avcC from the encoder, stts / stss / stsz / stsc / stco, an mp4a (AAC) or Opus track) + mdat, interleaved per second, moov first;
 * WebM = EBML + SeekHead / Info (duration) / Tracks / Cues / Clusters with an Opus track (and an alpha stream when transparent). A soundtrack (an AudioBuffer, music.js, audio.js) is rendered offline.
 *
 *   import { createRecorder, renderStill, recordClip, turntable, createReplayBuffer } from 'lens-graphics/recorder.js';
 *   const seq = createSequence({ duration: 12, autoplay: false, overlay: false, shots: [...] });   // sequence.js: autoplay off, the recorder drives the time
 *   const render = (t, dt) => {                                           // draw the frame at time t (dt is 0 on the first call)
 *     seq.seek(t).update(0, camera);                                      // seek alone does not move the camera: update(0, camera) poses it
 *     ocean.time = t; ocean.update(0, camera); sky.update(dt, camera);    // time-derived parts seek, the rest step by dt
 *     post.render(dt);                                                    // or renderer.render(scene, camera): the frame must be DRAWN here
 *   };
 *   const rec = createRecorder({ renderer, camera, post, render, width: 1920, height: 1080, fps: 60, duration: 12, supersample: 2,
 *     motionBlur: 4, audio: { style: 'orchestral-tension', seed: 7 } });   // audio also: an AudioBuffer, createMusic(), createAudio(), (seconds, rate) => buffer
 *   rec.onProgress = (p, s) => (bar.style.width = p * 100 + '%');        // s: { frame, frames, fps (render speed), eta (s) }
 *   const blob = await rec.start(); rec.download('trailer');               // rec.info: { format, codec, audioCodec, width, height, ... }; rec.warnings: setup problems
 *   const poster = await renderStill({ renderer, camera, render, t: 3, width: 3840, height: 2160 });   // a PNG Blob
 *   const clip = await recordClip({ seconds: 6, inputs: [{ at: 0.5, action: 'right', for: 2 }, { at: 1, key: 'Space' }] });   // a finished game, one call
 *   const spin = turntable({ camera, target: hero, radius: 6, height: 1.6, duration: 8 });   // spin(t) poses the camera: a product / character turntable
 *   const rb = await createReplayBuffer({ renderer, seconds: 10 }).start(); onGoal(async () => rb.save().then(keepClip));   // instant replay of a live game
 *
 * HOW A GAME HANDS ITS TIME OVER: (1) the best: render(t, dt) steps the world by dt (0 on the first call) or seeks it to t (sequence.js seek(t), animations by
 * t) and draws. (2) A game that reads a clock object: pass clock: { time, dt, frame } and read it in the parts; the recorder writes it before every frame.
 * (3) An unchanged game with its own loop: leave render out; each frame the recorder advances the virtual clock and runs the page's queued
 * requestAnimationFrame / setAnimationLoop callbacks (game.js createGame, three's setAnimationLoop), so its dt is exactly 1 / fps. Timers (setTimeout,
 * setInterval) stay real time; randomness is the game's (random: seed makes Math.random seeded while recording). Pass ready (a promise, e.g. ui.loading.ready())
 * and warmup (frames drawn at the start time and thrown away) so streamed assets are in before frame 0. Only the canvas is filmed: DOM layers (ui.js HUD,
 * sequence.js overlay fades and letterbox: make it with overlay: false and draw the fade) are not. While render runs, do not wait on requestAnimationFrame.
 *
 * createRecorder({ renderer (three.js; or canvas: any canvas, 2D games too), render (fn(t, dt), may return a promise; omit for the page's own loop), camera
 *   (aspect follows the video), post (a post.js stack: resized with post.setSize and pinned to 'high' while recording), scene (transparent clears its background),
 *   width (1920), height (1080) (rounded down to even), fps (30), duration (5 s) or frames, start (0: time of the first frame), format ('auto': mp4 when the
 *   browser encodes H.264, else webm; 'mp4' | 'webm' | 'png-sequence' | 'mediarecorder' (real-time fallback, used by itself when WebCodecs is missing; best effort: it may drop frames under load, and records no sound)), codec ('vp8' prefers VP8 over VP9 in a WebM),
 *   quality ('high' | 'medium' | 'max': bits per pixel 0.12 | 0.06 | 0.25; a settings.js createQuality object is taken as the governor to pin) or bitrate (bits/s), keyframeInterval (2 s), supersample (1: render N x and
 *   average down; capped by the GPU's largest canvas), motionBlur (0: sub-frames per frame, e.g. 8), shutter (180: degrees, the fraction of the frame the shutter
 *   is open), transparent (false: renderer must have alpha: true; auto / mp4 / webm then write a VP9 WebM with alpha: browsers' encoders drop alpha, so the matte is encoded
 *   as a second stream in BlockAdditionals, the WebM alpha layout Chrome and libvpx play; png-sequence keeps alpha too; MP4 has none), dither (true),
 *   audio (AudioBuffer | Promise | music.js options { style, seed, intensity, events } | an object with render(seconds) | fn(seconds, sampleRate)),
 *   audioBitrate (192000), clock (an object to write { time, dt, frame, recording } into), ready (promise awaited before frame 0), warmup (0 frames),
 *   virtualClock (true), random (null: a seed makes Math.random seeded during the recording), pinQuality (true: settings.js governor and post.js held at
 *   'high' while recording, put back after), directory (a FileSystemDirectoryHandle: png-sequence frames are written there, no zip, no memory),
 *   onProgress (fn(p, stats)), onFrame (fn(frame, canvas): after each composited frame), beforeFrame (fn(t, dt): before each draw, e.g. scripted input),
 *   layers ([canvas]: drawn over the main canvas, e.g. a game.js overlay HUD), name ('render': download file name) })
 * -> rec { start() -> Promise<Blob> (the same promise as result), result, progress (0..1), onProgress, state ('idle' | 'recording' | 'done' | 'cancelled' |
 *    'error'), info, clock, cancel(), download(name?) (waits for the result), still(t, { width, height, supersample }) -> Promise<PNG Blob> }
 *
 * renderStill({ renderer | canvas, render, camera, post, scene, t: 0, width, height (default the canvas size), supersample: 2, transparent, type: 'image/png',
 *   imageQuality (jpeg / webp 0..1), prerun: false (true steps render from start to t at fps first, for a stateful scene) }) -> Promise<Blob>.
 * turntable({ camera, target: [0,0,0] (Vector3 | Object3D | [x,y,z] | fn(t)), radius: 8, height: 2, lookHeight: 0, turns: 1, duration: 8, startAngle: 0,
 *   ease: 'linear' | 'inOut', bob: 0 (m of up-down drift), dolly: 0 (radius change over the turn) }) -> pose(t) (moves the camera, returns it).
 * recordClip({ seconds: 5, fps: 30, width / height (default the canvas, at most 1920x1080), inputs: [{ at (s), action (window.game.hold, testhook.js) | key
 *   (KeyboardEvent code: 'Space', 'ArrowLeft', 'KeyW'), for: 0.1 (s held) }], canvas (default the largest visible canvas) | renderer (+ camera, post: renders at
 *   the video size; a bare WebGL canvas is filmed at its own size), layers (default: canvases lying over it), render (default: the page's own loop, on the
 *   virtual clock), format, name: 'clip', download: false, ...createRecorder options }) -> Promise<{ blob, info, warnings, download(name) }>: a gameplay clip of a
 *   finished game page in one call (for builders and benches). The game continues from where it is; a paused window.game is resumed (resume: false keeps it).
 * Mistakes are warned on the console (and in rec.warnings) with the fix: a black or empty frame 0, a page loop that queued no frame, a WebGL canvas filmed
 *   without its renderer, sizes the GPU cannot render, MediaRecorder dropping frames.
 * GAMEPLAY REPLAY (games exposed with testhook.js exposeGame over a game.js createGame, whose state moves only in fixed steps): recordGameplay({ hook:
 *   window.game }) -> { stop() -> log, log } logs every key / pointer / wheel event stamped with the game's step, plus the seed and URL. Start it at load (step 0).
 *   To film it, open the page with ?seed=<log.seed>&paused=1 and record with render: replayGameplay(log) (fn(t, dt): re-dispatches the events at their steps
 *   and steps the game to t, so the same seed + steps + inputs give the same run). Pointer-lock look (movementX/Y) replays; gamepads and real-time
 *   timers do not. probeCodecs({ width, height, fps }) -> { avc, vp9, vp8, aac, opus, alpha (a WebM with alpha can be written), mediaRecorder } says what this
 *   browser can encode.
 * INSTANT REPLAY: createReplayBuffer({ renderer | canvas, seconds: 10, fps: 30, width / height (default the canvas, at most 1920x1080), format: 'auto' (mp4 when
 *   H.264 encodes, else webm) | 'mp4' | 'webm', bitrate, keyframeInterval: 0.5, layers }) -> rb { start() -> Promise<rb>, stop(), save() -> Promise<Blob>, info,
 *   state }: a live game keeps its last `seconds` encoded in memory (real time, the canvas read on each real frame, no sound) and save() writes them as a file
 *   (from the keyframe at or before the window: up to keyframeInterval longer), e.g. on a goal or a death. It pauses while an offline recording runs.
 * createRecorderPanel({ ...createRecorder options, duration: 10, fps: 60, resolution: '1080p' ('720p' | '1080p' | '1440p' | '4k' | 'window'), format: 'auto',
 *   parent: document.body, corner: 'bottom-right', open: true, title: 'Render video' }) -> { element, open(), close(), toggle(), render() -> Promise<Blob>,
 *   recorder, dispose() }: an opt-in floating panel (resolution, fps, length, format, quality, motion blur, progress bar, download) in the page's ui.js theme.
 * Exported muxers for other uses: muxMP4({ video, audio }), muxWebM({ video, audio, duration }), zipStore(files) -> Blob, encodeWAV(audioBuffer) -> ArrayBuffer.
 */

import { currentQuality } from './settings.js';

const HAS_DOC = typeof document !== 'undefined';
const W = typeof window !== 'undefined' ? window : globalThis;
const HAS_VE = typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
const HAS_AE = typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined';
const REAL_RAF = W.requestAnimationFrame ? W.requestAnimationFrame.bind(W) : null;   // the replay buffer runs on real frames, even while a recording owns the clock
let sessions = 0;   // offline recordings open now (the replay buffer pauses during them: the canvas is resized and the clock is virtual)
const QUALITY_BPP = { medium: 0.06, high: 0.12, max: 0.25 };

// ---------------------------------------------------------------------------------------------------------------- bytes
const u8 = (n) => new Uint8Array([n & 255]);
const u16 = (n) => new Uint8Array([(n >> 8) & 255, n & 255]);
const u24 = (n) => new Uint8Array([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
const u32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0); return b; };
const u64 = (n) => { const b = new Uint8Array(8); const d = new DataView(b.buffer); d.setUint32(0, Math.floor(n / 4294967296)); d.setUint32(4, n >>> 0); return b; };
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const zeros = (n) => new Uint8Array(n);
const bytesOf = (b) => (b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b));
function cat(parts) {
  const flat = []; const walk = (p) => { if (p == null || p === false) return; if (Array.isArray(p)) p.forEach(walk); else flat.push(p); }; walk(parts);
  let n = 0; for (const p of flat) n += p.length;
  const out = new Uint8Array(n); let o = 0; for (const p of flat) { out.set(p, o); o += p.length; } return out;
}

// ---------------------------------------------------------------------------------------------------------------- MP4 (ISO BMFF)
const box = (type, ...parts) => { const body = cat(parts); return cat([u32(body.length + 8), ascii(type), body]); };
const fbox = (type, v, flags, ...parts) => box(type, u8(v), u24(flags), ...parts);
const MATRIX = cat([0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(u32));
const descr = (tag, body) => cat([u8(tag), body.length < 128 ? u8(body.length) : new Uint8Array([0x80 | (body.length >> 21 & 127), 0x80 | (body.length >> 14 & 127), 0x80 | (body.length >> 7 & 127), body.length & 127]), body]);
const runs = (vals) => { const r = []; for (const v of vals) { const l = r[r.length - 1]; if (l && l[1] === v) l[0]++; else r.push([1, v]); } return r; };
const CS_PRIM = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 }, CS_TRC = { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13, pq: 16, hlg: 18 };
const CS_MAT = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };

/**
 * muxMP4({ video: { codec: 'avc1.640028', width, height, timescale, description (avcC bytes), colorSpace?, samples: [{ data, pts (ticks), key }] in decode order },
 *   audio?: { codec: 'aac' | 'opus', sampleRate, channels, description?, bitrate?, priming? (samples cut by an edit list), length? (samples played),
 *     samples: [{ data, duration (ticks) }] } }) -> Blob (video/mp4)
 */
export function muxMP4({ video, audio = null }) {
  const vs = video.samples, ts = video.timescale;
  const dts = vs.map((s) => s.pts).sort((a, b) => a - b);
  const frameDur = vs.length > 1 ? Math.max(1, Math.round((dts[dts.length - 1] - dts[0]) / (vs.length - 1))) : video.frameDuration || 1;
  const vDeltas = dts.map((d, i) => (i + 1 < dts.length ? dts[i + 1] - d : frameDur));
  const vDur = vDeltas.reduce((a, b) => a + b, 0);
  const ctts = vs.map((s, i) => s.pts - dts[i]); const needCtts = ctts.some((c) => c !== 0);
  const as = audio ? audio.samples : [];
  const aDeltas = as.map((s) => s.duration), aDur = aDeltas.reduce((a, b) => a + b, 0);
  // chunks: one second of video, then the audio of that second
  const vChunks = [], aChunks = [], order = [];
  const perChunk = Math.max(1, Math.round(ts / frameDur));
  let ai = 0, aT = 0;
  for (let i = 0, c = 0; i < vs.length; i += perChunk, c++) {
    const n = Math.min(perChunk, vs.length - i); vChunks.push({ first: i, n }); order.push(['v', vChunks.length - 1]);
    const tEnd = (i + n >= vs.length) ? Infinity : dts[i + n] / ts;
    const a0 = ai; while (ai < as.length && (aT / audio.sampleRate) < tEnd) { aT += aDeltas[ai]; ai++; }
    if (ai > a0) { aChunks.push({ first: a0, n: ai - a0 }); order.push(['a', aChunks.length - 1]); }
  }
  let payload = 0; for (const s of vs) payload += s.data.length; for (const s of as) payload += s.data.length;
  const big = payload > 4.2e9;
  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'));
  const stsc = (chunks) => { const e = []; chunks.forEach((c, i) => { const l = e[e.length - 1]; if (!l || l[1] !== c.n) e.push([i + 1, c.n]); }); return fbox('stsc', 0, 0, u32(e.length), e.map(([f, n]) => cat([u32(f), u32(n), u32(1)]))); };
  const stco = (offs) => (big ? fbox('co64', 0, 0, u32(offs.length), offs.map(u64)) : fbox('stco', 0, 0, u32(offs.length), offs.map(u32)));
  const stsz = (samples) => fbox('stsz', 0, 0, u32(0), u32(samples.length), samples.map((s) => u32(s.data.length)));
  const stts = (deltas) => { const r = runs(deltas); return fbox('stts', 0, 0, u32(r.length), r.map(([n, d]) => cat([u32(n), u32(d)]))); };
  const tkhd = (id, dur, vol, w, h) => fbox('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(dur), zeros(8), u16(0), u16(0), u16(vol), u16(0), MATRIX, u32(w * 65536), u32(h * 65536));
  const mdhd = (scale, dur) => fbox('mdhd', 0, 0, u32(0), u32(0), u32(scale), u32(dur), u16(0x55c4), u16(0));
  const hdlr = (t, name) => fbox('hdlr', 0, 0, u32(0), ascii(t), zeros(12), ascii(name), u8(0));
  const dinf = box('dinf', fbox('dref', 0, 0, u32(1), fbox('url ', 0, 1)));
  // audio plays from `priming` for `length` samples (an edit list), so it starts with the first frame and ends with the last
  const aPlay = audio ? Math.min(audio.length || aDur, aDur - (audio.priming || 0)) : 0;
  const movieDur = Math.round(Math.max(vDur / ts, audio ? aPlay / audio.sampleRate : 0) * 1000);
  function moov(vOffs, aOffs) {
    const cs = video.colorSpace;
    const colr = cs && cs.primaries ? box('colr', ascii('nclx'), u16(CS_PRIM[cs.primaries] ?? 1), u16(CS_TRC[cs.transfer] ?? 1), u16(CS_MAT[cs.matrix] ?? 1), u8(cs.fullRange ? 0x80 : 0)) : null;
    const name = cat([u8(Math.min(31, 'lens-graphics'.length)), ascii('lens-graphics'), zeros(31 - 'lens-graphics'.length)]);
    const avc1 = box('avc1', zeros(6), u16(1), u16(0), u16(0), zeros(12), u16(video.width), u16(video.height), u32(0x00480000), u32(0x00480000), u32(0), u16(1), name,
      u16(0x18), u16(0xffff), box('avcC', bytesOf(video.description)), colr, box('pasp', u32(1), u32(1)));
    const vstbl = box('stbl', fbox('stsd', 0, 0, u32(1), avc1), stts(vDeltas),
      vs.some((s) => !s.key) ? fbox('stss', 0, 0, u32(vs.filter((s) => s.key).length), vs.map((s, i) => (s.key ? u32(i + 1) : null))) : null,
      needCtts ? fbox('ctts', 1, 0, u32(vs.length), ctts.map((c) => cat([u32(1), u32(c)]))) : null,
      stsc(vChunks), stsz(vs), stco(vOffs));
    const vtrak = box('trak', tkhd(1, Math.round(vDur / ts * 1000), 0, video.width, video.height),
      box('mdia', mdhd(ts, vDur), hdlr('vide', 'VideoHandler'), box('minf', fbox('vmhd', 0, 1, zeros(8)), dinf, vstbl)));
    let atrak = null;
    if (audio && as.length) {
      const head = cat([zeros(6), u16(1), zeros(8), u16(audio.channels), u16(16), u16(0), u16(0), u32(audio.sampleRate * 65536)]);
      let entry;
      if (audio.codec === 'opus') {
        const d = audio.description ? bytesOf(audio.description) : null;
        const preSkip = d && d.length >= 12 ? d[10] | (d[11] << 8) : 312;
        entry = box('Opus', head, box('dOps', u8(0), u8(audio.channels), u16(preSkip), u32(audio.sampleRate), u16(0), u8(0)));
      } else {
        const fi = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000].indexOf(audio.sampleRate);
        const asc = audio.description && bytesOf(audio.description).length ? bytesOf(audio.description) : u16((2 << 11) | ((fi < 0 ? 3 : fi) << 7) | (audio.channels << 3));
        const br = audio.bitrate || 192000;
        const dcd = descr(4, cat([u8(0x40), u8(0x15), u24(0), u32(br), u32(br), descr(5, asc)]));
        entry = box('mp4a', head, fbox('esds', 0, 0, descr(3, cat([u16(2), u8(0), dcd, descr(6, u8(2))]))));
      }
      const astbl = box('stbl', fbox('stsd', 0, 0, u32(1), entry), stts(aDeltas), stsc(aChunks), stsz(as), stco(aOffs));
      const segMs = Math.round(aPlay / audio.sampleRate * 1000);
      const edts = audio.priming || audio.length ? box('edts', fbox('elst', 0, 0, u32(1), u32(segMs), u32(audio.priming || 0), u16(1), u16(0))) : null;
      atrak = box('trak', tkhd(2, segMs, 0x0100, 0, 0), edts,
        box('mdia', mdhd(audio.sampleRate, aDur), hdlr('soun', 'SoundHandler'), box('minf', fbox('smhd', 0, 0, u16(0), u16(0)), dinf, astbl)));
    }
    const mvhd = fbox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieDur), u32(0x00010000), u16(0x0100), u16(0), zeros(8), MATRIX, zeros(24), u32(atrak ? 3 : 2));
    return box('moov', mvhd, vtrak, atrak);
  }
  const mdatHead = big ? cat([u32(1), ascii('mdat'), u64(payload + 16)]) : cat([u32(payload + 8), ascii('mdat')]);
  const size0 = moov(vChunks.map(() => 0), aChunks.map(() => 0)).length;
  let off = ftyp.length + size0 + mdatHead.length; const vOffs = [], aOffs = [], parts = [];
  for (const [k, i] of order) {
    const c = k === 'v' ? vChunks[i] : aChunks[i], list = k === 'v' ? vs : as;
    (k === 'v' ? vOffs : aOffs)[i] = off;
    for (let j = c.first; j < c.first + c.n; j++) { parts.push(list[j].data); off += list[j].data.length; }
  }
  return new Blob([ftyp, moov(vOffs, aOffs), mdatHead, ...parts], { type: 'video/mp4' });
}

// ---------------------------------------------------------------------------------------------------------------- WebM (Matroska)
const idBytes = (id) => (id > 0xffffff ? u32(id) : id > 0xffff ? u24(id) : id > 0xff ? u16(id) : u8(id));
function vint(n) {
  for (let len = 1; len <= 8; len++) {
    if (n < 2 ** (7 * len) - 1) { const b = new Uint8Array(len); let v = n; for (let i = len - 1; i >= 0; i--) { b[i] = v % 256; v = Math.floor(v / 256); } b[0] |= 1 << (8 - len); return b; }
  }
  throw new Error('recorder: element too large');
}
const el = (id, ...payload) => { const body = cat(payload); return cat([idBytes(id), vint(body.length), body]); };
const uint = (n) => { const b = []; do { b.unshift(n % 256); n = Math.floor(n / 256); } while (n > 0); return new Uint8Array(b); };
const f64 = (x) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, x); return b; };
const i16 = (n) => { const b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, n); return b; };

/**
 * muxWebM({ video: { codecId: 'V_VP9' | 'V_VP8', width, height, alpha?, frames: [{ data, ts (µs), key, alpha? }] },
 *   audio?: { codecId: 'A_OPUS', sampleRate, channels, private (OpusHead), delay (ns), frames: [{ data, ts (µs) }] }, duration (µs) }) -> Blob (video/webm)
 */
export function muxWebM({ video, audio = null, duration }) {
  const ebml = el(0x1a45dfa3, el(0x4286, uint(1)), el(0x42f7, uint(1)), el(0x42f2, uint(4)), el(0x42f3, uint(8)), el(0x4282, ascii('webm')), el(0x4287, uint(4)), el(0x4285, uint(2)));
  const info = el(0x1549a966, el(0x2ad7b1, uint(1000000)), el(0x4d80, ascii('lens-graphics recorder')), el(0x5741, ascii('lens-graphics')), el(0x4489, f64(duration / 1000)));
  const fd = video.frames.length > 1 ? (video.frames[video.frames.length - 1].ts - video.frames[0].ts) / (video.frames.length - 1) : 33333;
  const vTrack = el(0xae, el(0xd7, uint(1)), el(0x73c5, uint(1)), el(0x9c, uint(0)), el(0x86, ascii(video.codecId)), el(0x83, uint(1)), el(0x23e383, uint(Math.round(fd * 1000))),
    el(0xe0, el(0xb0, uint(video.width)), el(0xba, uint(video.height)), video.alpha ? el(0x53c0, uint(1)) : null));
  const aTrack = audio && audio.frames.length ? el(0xae, el(0xd7, uint(2)), el(0x73c5, uint(2)), el(0x9c, uint(0)), el(0x86, ascii(audio.codecId)), el(0x83, uint(2)),
    audio.private ? el(0x63a2, bytesOf(audio.private)) : null, el(0x56aa, uint(Math.round(audio.delay || 0))), el(0x56bb, uint(80000000)),
    el(0xe1, el(0xb5, f64(audio.sampleRate)), el(0x9f, uint(audio.channels)))) : null;
  const tracks = el(0x1654ae6b, vTrack, aTrack);
  // blocks in time order (video first on a tie), new cluster on each video keyframe or every 30 s
  const blocks = video.frames.map((f) => ({ ...f, track: 1 })).concat(aTrack ? audio.frames.map((f) => ({ ...f, track: 2, key: true })) : []);
  blocks.sort((a, b) => a.ts - b.ts || a.track - b.track);
  const clusters = []; let cur = null; let prevVideoMs = 0;
  for (const b of blocks) {
    const ms = Math.round(b.ts / 1000);
    if (!cur || (b.track === 1 && b.key && cur.hasVideo) || ms - cur.ms > 30000) { cur = { ms, parts: [], key: b.track === 1 && b.key, hasVideo: false }; clusters.push(cur); }
    if (b.track === 1) cur.hasVideo = true;
    const head = cat([u8(0x80 | b.track), i16(ms - cur.ms)]);
    if (b.alpha) cur.parts.push(el(0xa0, el(0xa1, head, u8(0), bytesOf(b.data)), el(0x75a1, el(0xa6, el(0xee, uint(1)), el(0xa5, bytesOf(b.alpha)))), b.key ? null : el(0xfb, i16(prevVideoMs - ms))));
    else cur.parts.push(el(0xa3, head, u8(b.key ? 0x80 : 0), bytesOf(b.data)));
    if (b.track === 1) prevVideoMs = ms;
  }
  const clusterBytes = clusters.map((c) => el(0x1f43b675, el(0xe7, uint(c.ms)), c.parts));
  // fixed-width (8 byte) positions keep the sizes of SeekHead and Cues independent of the values they hold
  const fixed = (n) => u64(n);
  const seek = (id, pos) => el(0x4dbb, el(0x53ab, idBytes(id)), el(0x53ac, fixed(pos)));
  const cuesFor = (pos) => el(0x1c53bb6b, clusters.map((c, i) => (c.key ? el(0xbb, el(0xb3, fixed(c.ms)), el(0xb7, el(0xf7, uint(1)), el(0xf1, fixed(pos[i])))) : null)));
  const seekHeadFor = (iP, tP, cP) => el(0x114d9b74, seek(0x1549a966, iP), seek(0x1654ae6b, tP), seek(0x1c53bb6b, cP));
  const sLen = seekHeadFor(0, 0, 0).length, cLen = cuesFor(clusters.map(() => 0)).length;
  const pos = []; let p = sLen + info.length + tracks.length + cLen; for (const c of clusterBytes) { pos.push(p); p += c.length; }
  const head = cat([seekHeadFor(sLen, sLen + info.length, sLen + info.length + tracks.length), info, tracks, cuesFor(pos)]);
  const segSize = p;
  const segHead = cat([u32(0x18538067), new Uint8Array([0x01]), (() => { const b = new Uint8Array(7); let v = segSize; for (let i = 6; i >= 0; i--) { b[i] = v % 256; v = Math.floor(v / 256); } return b; })()]);
  return new Blob([ebml, segHead, head, ...clusterBytes], { type: 'video/webm' });
}

// MediaRecorder writes WebM with no duration, no cues and wall-clock timestamps: read its frames back (a flat EBML scan) and write them again, re-timed.
const EBML_MASTERS = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xe0, 0xa0]);
function readWebMFrames(b) {
  const vintAt = (o) => { const f = b[o]; let len = 1; while (len <= 8 && !(f & (0x80 >> (len - 1)))) len++; let v = f & ((0x80 >> (len - 1)) - 1), ones = v === (0x80 >> (len - 1)) - 1; for (let i = 1; i < len; i++) { v = v * 256 + b[o + i]; if (b[o + i] !== 255) ones = false; } return { v, len, unknown: ones }; };
  const idAt = (o) => { const f = b[o]; let len = 1; while (len <= 4 && !(f & (0x80 >> (len - 1)))) len++; let v = 0; for (let i = 0; i < len; i++) v = v * 256 + b[o + i]; return { v, len }; };
  const tracks = []; const frames = []; let o = 0, cluster = 0, tr = null;
  while (o < b.length - 2) {
    const id = idAt(o), sz = vintAt(o + id.len), start = o + id.len + sz.len;
    if (EBML_MASTERS.has(id.v)) { if (id.v === 0xae) tracks.push(tr = { number: 0, codecId: '', width: 0, height: 0 }); o = start; continue; }
    if (sz.unknown || start + sz.v > b.length) break;
    const body = b.subarray(start, start + sz.v), num = () => body.reduce((x, y) => x * 256 + y, 0);
    if (id.v === 0xe7) cluster = num();
    else if (tr && id.v === 0xd7) tr.number = num(); else if (tr && id.v === 0x86) tr.codecId = new TextDecoder().decode(body);
    else if (tr && id.v === 0xb0) tr.width = num(); else if (tr && id.v === 0xba) tr.height = num();
    else if (id.v === 0xa3 || id.v === 0xa1) { const t = vintAt(start); const rel = (body[t.len] << 24 >> 16) | body[t.len + 1]; frames.push({ track: t.v, ms: cluster + rel, key: id.v === 0xa1 || !!(body[t.len + 2] & 0x80), data: body.slice(t.len + 3) }); }
    o = start + sz.v;
  }
  return { tracks, frames };
}
// a VP8 / VP9 keyframe read from the bitstream: MediaRecorder's block flags are not trusted (Chrome flags every frame written after a resume as key)
function vpxKey(codecId, d, flag) {
  if (!d || !d.length) return flag;
  if (codecId === 'V_VP8') return (d[0] & 1) === 0;
  if (codecId !== 'V_VP9' || (d[0] >> 6) !== 2) return flag;
  const profile = ((d[0] >> 5) & 1) | (((d[0] >> 4) & 1) << 1), b = profile === 3 ? 2 : 3;   // bits after frame_marker + profile (+ a reserved bit in profile 3)
  if ((d[0] >> b) & 1) return false;                                                        // show_existing_frame
  return ((d[0] >> (b - 1)) & 1) === 0;                                                     // frame_type 0 = key
}
async function remuxRecorded(blob, fps, frames, warn) {
  try {
    const { tracks, frames: fr } = readWebMFrames(new Uint8Array(await blob.arrayBuffer()));
    const v = tracks.find((t) => t.codecId.startsWith('V_')); if (!v) return blob;
    const vf = fr.filter((f) => f.track === v.number);
    const exact = vf.length === frames;   // one frame per request: re-time them exactly; otherwise keep the recorder's times
    if (!exact) warn(`MediaRecorder kept ${vf.length} of ${frames} frames (it drops frames under load): the file keeps its own real-time timing`);
    const out = vf.map((f, i) => ({ data: f.data, key: vpxKey(v.codecId, f.data, f.key), ts: exact ? Math.round(i * 1e6 / fps) : (f.ms - vf[0].ms) * 1000 }));
    return muxWebM({ video: { codecId: v.codecId, width: v.width, height: v.height, frames: out }, duration: exact ? frames / fps * 1e6 : out[out.length - 1].ts + 1e6 / fps });
  } catch (e) { console.warn('recorder: could not remux the MediaRecorder file, kept as is:', e); return blob; }
}

// ---------------------------------------------------------------------------------------------------------------- ZIP (store) + WAV
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b, c = 0xffffffff) => { for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return c; };
const le = (n, len) => { const b = new Uint8Array(len); for (let i = 0; i < len; i++) { b[i] = n & 255; n = Math.floor(n / 256); } return b; };
/** zipStore([{ name, data: Uint8Array | ArrayBuffer | Blob }]) -> Promise<Blob> (an uncompressed zip: PNGs are already compressed). */
export async function zipStore(files) {
  const parts = [], central = []; let off = 0;
  for (const f of files) {
    const data = f.data instanceof Blob ? new Uint8Array(await f.data.arrayBuffer()) : bytesOf(f.data);
    const crc = (crc32(data) ^ 0xffffffff) >>> 0, name = new TextEncoder().encode(f.name);
    const common = cat([le(20, 2), le(0x0800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc, 4), le(data.length, 4), le(data.length, 4), le(name.length, 2), le(0, 2)]);
    const local = cat([le(0x04034b50, 4), common, name]);
    central.push(cat([le(0x02014b50, 4), le(20, 2), common, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4), name]));
    parts.push(local, data); off += local.length + data.length;
    if (off > 4294967295) throw new Error('recorder: the PNG sequence is over 4 GB: pass directory (a FileSystemDirectoryHandle) to write the frames to disk');
  }
  const cd = cat(central);
  return new Blob([...parts, cd, cat([le(0x06054b50, 4), le(0, 4), le(files.length, 2), le(files.length, 2), le(cd.length, 4), le(off, 4), le(0, 2)])], { type: 'application/zip' });
}
/** encodeWAV(audioBuffer) -> ArrayBuffer (16-bit PCM). */
export function encodeWAV(buf) {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate, out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const s = (o, t) => { for (let i = 0; i < 4; i++) out.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); s(8, 'WAVE'); s(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); s(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) out.setInt16(o, Math.max(-1, Math.min(1, data[c][i])) * 32767, true);
  return out.buffer;
}

// ---------------------------------------------------------------------------------------------------------------- compositor
// Its own WebGL2 context: takes any canvas (WebGL, 2D), averages supersamples and motion-blur sub-frames in linear light in a float buffer, writes 8-bit sRGB
// (dithered when it averaged) with straight alpha. Falls back to a 2D canvas (drawImage, running average) without WebGL2.
const VS = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FS_ADD = `#version 300 es
precision highp float; uniform sampler2D src; uniform vec2 outSize; uniform int k; uniform float w; out vec4 o;
vec3 lin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main() {
  vec2 px = vec2(gl_FragCoord.x - 0.5, outSize.y - gl_FragCoord.y - 0.5); vec4 s = vec4(0.0);
  for (int j = 0; j < 8; j++) { if (j >= k) break; for (int i = 0; i < 8; i++) { if (i >= k) break;
    vec4 c = texture(src, (px + (vec2(i, j) + 0.5) / float(k)) / outSize); s += vec4(lin(c.rgb) * c.a, c.a); } }
  o = s / float(k * k) * w;
}`;
const FS_OUT = `#version 300 es
precision highp float; uniform sampler2D acc; uniform float dither; uniform float seed; uniform int keepAlpha; out vec4 o;   // keepAlpha 0 opaque, 1 straight alpha, 2 the matte (alpha as grey)
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
void main() {
  vec4 c = texelFetch(acc, ivec2(gl_FragCoord.xy), 0); vec3 rgb = c.a > 1e-5 ? c.rgb / c.a : vec3(0.0);
  vec3 s = srgb(clamp(rgb, 0.0, 1.0)) + dither * (h(gl_FragCoord.xy) + h(gl_FragCoord.yx + 7.31) - 1.0) / 255.0;
  o = keepAlpha == 2 ? vec4(vec3(c.a), 1.0) : vec4(s, keepAlpha == 1 ? c.a : 1.0);
}`;

function createCompositor(width, height, { transparent = false, dither = true } = {}) {
  const canvas = HAS_DOC ? document.createElement('canvas') : new OffscreenCanvas(width, height);
  canvas.width = width; canvas.height = height;
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false });
  if (!gl) return createCompositor2D(canvas, width, height);
  const float = !!gl.getExtension('EXT_color_buffer_float');
  const prog = (fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('recorder shader: ' + gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('recorder link: ' + gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  };
  const add = prog(FS_ADD), out = prog(FS_OUT);
  const src = gl.createTexture(); let srcW = 0, srcH = 0;
  gl.bindTexture(gl.TEXTURE_2D, src);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const acc = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, acc);
  gl.texStorage2D(gl.TEXTURE_2D, 1, float ? gl.RGBA32F : gl.RGBA8, width, height);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, acc, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); return createCompositor2D(HAS_DOC ? document.createElement('canvas') : new OffscreenCanvas(width, height), width, height); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindVertexArray(gl.createVertexArray());
  let samples = 0;
  return {
    canvas, width, height, kind: float ? 'webgl2-float' : 'webgl2-8bit',
    begin() { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, width, height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); samples = 0; },
    add(source, weight = 1) {
      const sw = source.width, sh = source.height;
      gl.bindTexture(gl.TEXTURE_2D, src);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      if (sw !== srcW || sh !== srcH) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source); srcW = sw; srcH = sh; } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, width, height);
      gl.useProgram(add.p); gl.uniform1i(add.u.src, 0); gl.uniform2f(add.u.outSize, width, height);
      gl.uniform1i(add.u.k, Math.max(1, Math.min(8, Math.round(sw / width)))); gl.uniform1f(add.u.w, weight);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND);
      samples += Math.max(1, Math.round(sw / width)) ** 2;
    },
    resolve(frame = 0, mode = transparent ? 1 : 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, width, height);
      gl.useProgram(out.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, acc); gl.uniform1i(out.u.acc, 0);
      gl.uniform1f(out.u.dither, dither && samples > 1 ? 1 : 0); gl.uniform1f(out.u.seed, (frame % 97) * 1.37); gl.uniform1i(out.u.keepAlpha, mode);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    // the alpha plane as an I420 frame (Y = alpha, full range; the encoder's RGB -> YUV would squeeze it to 16..235), for the WebM alpha stream
    matte(init) {
      this.resolve(0, 2); const px = new Uint8Array(width * height * 4), n = width * height, yuv = new Uint8Array(n * 1.5).fill(128, n);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let y = 0; y < height; y++) { const src = (height - 1 - y) * width * 4, dst = y * width; for (let x = 0; x < width; x++) yuv[dst + x] = px[src + x * 4]; }
      return new VideoFrame(yuv, { format: 'I420', codedWidth: width, codedHeight: height, ...init });
    },
    peek() { const px = new Uint8Array(width * height * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px); return lumaPeek(px); },
    dispose() { const e = gl.getExtension('WEBGL_lose_context'); if (e) e.loseContext(); },
  };
}
// the brightest pixel and the highest alpha over a sparse grid: is the frame black / empty?
function lumaPeek(px) { let luma = 0, alpha = 0; const step = Math.max(4, ((px.length / 4 / 4096) | 0) * 4); for (let i = 0; i < px.length; i += step) { luma = Math.max(luma, 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]); alpha = Math.max(alpha, px[i + 3]); } return { luma, alpha }; }
function createCompositor2D(canvas, width, height) {
  const ctx = canvas.getContext('2d', { alpha: true }); let n = 0;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  return {
    canvas, width, height, kind: '2d',
    begin() { ctx.globalAlpha = 1; ctx.clearRect(0, 0, width, height); n = 0; },
    add(source) { n++; ctx.globalAlpha = 1 / n; ctx.drawImage(source, 0, 0, width, height); ctx.globalAlpha = 1; },
    resolve() {}, dispose() {}, peek() { return lumaPeek(ctx.getImageData(0, 0, width, height).data); },
  };
}

// ---------------------------------------------------------------------------------------------------------------- virtual clock
function installClock({ seed = null } = {}) {
  const perf = W.performance, realNow = perf.now.bind(perf), realDate = Date.now, realRaf = W.requestAnimationFrame, realCaf = W.cancelAnimationFrame, realRandom = Math.random;
  let base = realNow(), now = base, id = 1 << 29, flushed = false; const dateOff = realDate() - base;
  const queue = new Map();
  perf.now = () => now; Date.now = () => Math.floor(now + dateOff);
  if (realRaf) { W.requestAnimationFrame = (cb) => { queue.set(++id, cb); return id; }; W.cancelAnimationFrame = (i) => (queue.has(i) ? queue.delete(i) : realCaf && realCaf.call(W, i)); }
  if (seed != null) { let s = (seed >>> 0) || 1; Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  return {
    realNow, realRaf,
    set(seconds) { now = base + seconds * 1000; },
    rebase(ts) { if (ts > base) now = base = ts; },   // the timestamp the page's last real frame got: virtual time continues from it
    ahead() { return flushed ? now - realNow() : 0; },   // ms the page's loop saw beyond real time
    flush() { flushed = true; const cbs = new Set(queue.values()); queue.clear();   // one call per distinct callback: a loop requested twice stays one loop
      for (const cb of cbs) cb(now); return cbs.size; },
    restore() {
      delete perf.now; if (typeof perf.now !== 'function') perf.now = realNow;
      Date.now = realDate; Math.random = realRandom;
      if (realRaf) { W.requestAnimationFrame = realRaf; W.cancelAnimationFrame = realCaf; for (const cb of new Set(queue.values())) realRaf.call(W, cb); queue.clear(); }
    },
  };
}
const yieldTask = () => new Promise((r) => { if (typeof MessageChannel === 'undefined') return setTimeout(r, 0); const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------------------------- codecs
const AVC_LEVELS = [[30, 1620, 40500], [31, 3600, 108000], [32, 5120, 216000], [40, 8192, 245760], [42, 8704, 522240], [50, 22080, 589824], [51, 36864, 983040], [52, 36864, 2073600], [60, 139264, 4177920], [61, 139264, 8355840], [62, 139264, 16711680]];
const VP9_LEVELS = [[10, 36864, 829440], [11, 73728, 2764800], [20, 122880, 4608000], [21, 245760, 9216000], [30, 552960, 20736000], [31, 983040, 36864000], [40, 2228224, 83558400], [41, 2228224, 160432128], [50, 8912896, 311951360], [51, 8912896, 588251136], [52, 8912896, 1176502272], [60, 35651584, 1176502272], [61, 35651584, 2353004544], [62, 35651584, 4706009088]];
function avcCodecs(w, h, fps) {
  const mbs = Math.ceil(w / 16) * Math.ceil(h / 16), rate = mbs * fps;
  const lv = (AVC_LEVELS.find(([, fs, r]) => mbs <= fs && rate <= r) || AVC_LEVELS[AVC_LEVELS.length - 1])[0];
  return ['64', '4d', '42'].map((p) => `avc1.${p}00${lv.toString(16).padStart(2, '0')}`);
}
function vp9Codec(w, h, fps) { const px = w * h; const lv = (VP9_LEVELS.find(([, ps, r]) => px <= ps && px * fps <= r) || VP9_LEVELS[VP9_LEVELS.length - 1])[0]; return `vp09.00.${String(lv).padStart(2, '0')}.08`; }
async function supported(cfg) { if (!HAS_VE) return null; try { const s = await VideoEncoder.isConfigSupported(cfg); return s.supported ? { ...cfg, ...(s.config || {}) } : null; } catch { return null; } }
async function videoConfig(kind, w, h, fps, bitrate) {
  const base = { width: w, height: h, framerate: fps, bitrate, bitrateMode: 'variable', latencyMode: 'quality', hardwareAcceleration: 'no-preference' };
  if (kind === 'avc') { for (const codec of avcCodecs(w, h, fps)) { const c = await supported({ ...base, codec, avc: { format: 'avc' } }); if (c) return c; } return null; }
  const codec = kind === 'vp9' ? vp9Codec(w, h, fps) : 'vp8';
  return supported({ ...base, codec });
}
async function audioSupported(codec, sampleRate = 48000, bitrate = 192000) { if (!HAS_AE) return false; try { return (await AudioEncoder.isConfigSupported({ codec, sampleRate, numberOfChannels: 2, bitrate })).supported; } catch { return false; } }
/** probeCodecs({ width, height, fps }) -> what this browser can encode (codec strings or null / booleans). */
export async function probeCodecs({ width = 1920, height = 1080, fps = 30 } = {}) {
  const br = width * height * fps * 0.12;
  const pick = async (k) => { const c = await videoConfig(k, width, height, fps, br); return c ? c.codec : null; };
  const mr = typeof MediaRecorder !== 'undefined' ? ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].filter((t) => MediaRecorder.isTypeSupported(t)) : [];
  return { webcodecs: HAS_VE, avc: await pick('avc'), vp9: await pick('vp9'), vp8: await pick('vp8'), alpha: !!(await pick('vp9') || await pick('vp8')),
    aac: await audioSupported('mp4a.40.2'), opus: await audioSupported('opus'), mediaRecorder: mr };
}

// ---------------------------------------------------------------------------------------------------------------- audio
async function resolveAudio(audio, seconds, sampleRate = 48000) {
  let buf = audio;
  if (typeof buf === 'function') buf = await buf(seconds, sampleRate);
  else if (buf && typeof buf.then === 'function') buf = await buf;
  else if (buf && typeof buf.render === 'function' && typeof AudioBuffer !== 'undefined' && !(buf instanceof AudioBuffer)) buf = await buf.render(seconds);
  else if (buf && typeof AudioBuffer !== 'undefined' && !(buf instanceof AudioBuffer) && !buf.buffer && (buf.style || buf.seed != null || buf.events || buf.intensity != null)) {
    const { renderMusic } = await import('./music.js'); buf = await renderMusic({ ...buf, seconds, sampleRate });
  }
  if (buf && buf.buffer && typeof AudioBuffer !== 'undefined' && buf.buffer instanceof AudioBuffer) buf = buf.buffer;
  if (typeof AudioBuffer === 'undefined' || !(buf instanceof AudioBuffer)) throw new Error('recorder: audio must give an AudioBuffer (an AudioBuffer, music.js options, an object with render(seconds), or a function)');
  const frames = Math.max(1, Math.round(seconds * sampleRate));
  if (buf.sampleRate === sampleRate && buf.numberOfChannels === 2 && buf.length === frames) return buf;
  const oc = new OfflineAudioContext(2, frames, sampleRate); const s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start(0);
  return oc.startRendering();
}
async function encodeAudio(buf, codec, bitrate) {
  const chunks = []; let config = null, err = null;
  const enc = new AudioEncoder({ output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); chunks.push({ data: d, ts: c.timestamp, dur: c.duration }); if (m && m.decoderConfig) config = m.decoderConfig; }, error: (e) => { err = e; } });
  enc.configure({ codec, sampleRate: buf.sampleRate, numberOfChannels: 2, bitrate });
  const N = 4800, L = buf.getChannelData(0), R = buf.getChannelData(1);
  for (let i = 0; i < buf.length; i += N) {
    const n = Math.min(N, buf.length - i), data = new Float32Array(n * 2); data.set(L.subarray(i, i + n), 0); data.set(R.subarray(i, i + n), n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: buf.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i * 1e6 / buf.sampleRate), data });
    enc.encode(ad); ad.close();
    if (enc.encodeQueueSize > 8) await yieldTask();
  }
  await enc.flush(); enc.close(); if (err) throw err;
  return { chunks, config };
}

// AAC encoders start with priming samples (2112 on most); the MP4 edit list cuts them. Measured, not assumed: encode an impulse, decode it, see where it lands.
async function measurePriming(codec, bitrate) {
  const fallback = codec.startsWith('mp4a') ? 2112 : 0;
  if (typeof AudioDecoder === 'undefined' || typeof EncodedAudioChunk === 'undefined') return fallback;
  try {
    const sr = 48000, at = 4800, buf = new AudioBuffer({ length: 9600, numberOfChannels: 2, sampleRate: sr });
    buf.getChannelData(0)[at] = buf.getChannelData(1)[at] = 0.9;
    const { chunks, config } = await encodeAudio(buf, codec, bitrate);
    const parts = []; let err = null;
    const dec = new AudioDecoder({ output: (d) => { const f = new Float32Array(d.numberOfFrames); d.copyTo(f, { planeIndex: 0, format: 'f32-planar' }); parts.push(f); d.close(); }, error: (e) => { err = e; } });
    dec.configure({ codec, sampleRate: sr, numberOfChannels: 2, ...(config && config.description ? { description: config.description } : {}) });
    for (const c of chunks) dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: c.ts, duration: c.dur || undefined, data: c.data }));
    await dec.flush(); dec.close(); if (err) return fallback;
    let i = 0, best = 0, idx = -1; for (const f of parts) for (let j = 0; j < f.length; j++, i++) if (Math.abs(f[j]) > best) { best = Math.abs(f[j]); idx = i; }
    return idx < 0 || best < 0.1 ? fallback : Math.max(0, idx - at);
  } catch { return fallback; }
}

// ---------------------------------------------------------------------------------------------------------------- session: sizes, clock, quality, compositor
function setDPR(v) {
  const d = Object.getOwnPropertyDescriptor(W, 'devicePixelRatio');
  try { Object.defineProperty(W, 'devicePixelRatio', { configurable: true, get: () => v }); } catch { return () => {}; }
  return () => { try { if (d) Object.defineProperty(W, 'devicePixelRatio', d); else delete W.devicePixelRatio; } catch { /* keep */ } };
}
function maxCanvas(renderer, canvas) {
  try { const gl = renderer ? renderer.getContext() : null; if (gl) return Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0], gl.getParameter(gl.MAX_TEXTURE_SIZE)); } catch { /* fall through */ }
  return canvas && canvas.getContext ? 16384 : 8192;
}

function openSession(o, width, height, warn) {
  const renderer = o.renderer || null, canvas = renderer ? renderer.domElement : o.canvas;
  if (!canvas) throw new Error('recorder: pass renderer (three.js) or canvas');
  const cap = Math.min(maxCanvas(renderer, canvas), 16384);
  let ss = Math.max(1, Math.round(o.supersample || 1));
  while (ss > 1 && Math.max(width, height) * ss > cap) ss--;
  if (ss < Math.round(o.supersample || 1)) warn(`supersample ${o.supersample} lowered to ${ss}: the GPU's largest canvas is ${cap} px`);
  const RW = width * ss, RH = height * ss;
  const undo = [], cam = o.camera && o.camera.isPerspectiveCamera ? o.camera : null;
  if (cam) { const a = cam.aspect; undo.push(() => { cam.aspect = a; cam.updateProjectionMatrix(); }); }
  // quality held at the top while recording (the governors would read the slow offline frames as a slow game); post sizes itself with devicePixelRatio 1
  if (o.pinQuality !== false) {
    const r = setDPR(1);
    const gov = o.quality || currentQuality();
    if (gov && gov.auto && gov.set) { const tier = gov.tier; gov.set(o.qualityTier || 'high'); undo.push(() => { gov.set(tier); gov.setAuto(true); }); }
    if (o.post && o.post.setQuality) { const was = o.post.quality; o.post.setQuality('high'); undo.push(() => o.post.setQuality(was === 'high' ? 'auto' : was)); }
    r();
  }
  // sizes: the canvas's drawing buffer becomes the render size; its CSS size (the page layout) is kept
  const css = canvas.style ? [canvas.style.width, canvas.style.height] : null;
  const keepCss = () => { if (css) { canvas.style.width = css[0]; canvas.style.height = css[1]; } };
  if (renderer) {
    const pr = renderer.getPixelRatio(), sz = { x: 0, y: 0, set(x, y) { this.x = x; this.y = y; return this; } }; renderer.getSize(sz);
    renderer.setPixelRatio(1);
    if (o.post && o.post.setSize) { const r = setDPR(1); o.post.setSize(RW, RH); r(); } else renderer.setSize(RW, RH, false);
    keepCss();
    undo.push(() => { renderer.setPixelRatio(pr); if (o.post && o.post.setSize) o.post.setSize(sz.x, sz.y); else renderer.setSize(sz.x, sz.y, false); keepCss(); });
  } else if (!canvas.getContext || !canvas.getContext('2d')) {
    // a WebGL canvas without its three.js renderer: resizing it behind the renderer's back would break its viewport, so it is filmed at its own size and scaled
    if (canvas.width !== RW || canvas.height !== RH) warn(`filming the WebGL canvas at its own ${canvas.width}x${canvas.height}, scaled to ${width}x${height}: pass renderer (and camera / post) to render at the video's size`);
  } else {
    // a 2D canvas: pages size it from CSS size x devicePixelRatio (game.js does, every frame), so the ratio is pinned to give the render size
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { width: 0, height: 0 };
    if (rect.width > 0) {
      undo.push(setDPR(RW / rect.width));
      if (Math.abs(rect.width / rect.height - width / height) > 0.01) warn(`the canvas is ${Math.round(rect.width)}x${Math.round(rect.height)} CSS px: its aspect differs from ${width}x${height}, the picture is stretched`);
    }
    if (o.resizeCanvas !== false && (canvas.width !== RW || canvas.height !== RH)) { const cw = canvas.width, ch = canvas.height; canvas.width = RW; canvas.height = RH; undo.push(() => { canvas.width = cw; canvas.height = ch; }); }
  }
  if (cam) { cam.aspect = width / height; cam.updateProjectionMatrix(); }
  if (o.onResize) { o.onResize(RW, RH); undo.push(() => o.onResize(canvas.width, canvas.height)); }
  if (o.transparent && renderer) {
    const a = renderer.getClearAlpha(); renderer.setClearAlpha(0); undo.push(() => renderer.setClearAlpha(a));
    if (renderer.getContext().getContextAttributes().alpha === false) warn('transparent: the renderer was made without alpha: true, so the canvas is opaque');
    if (o.scene && o.scene.background) { const bg = o.scene.background; o.scene.background = null; undo.push(() => { o.scene.background = bg; }); }
  }
  const clock = o.virtualClock !== false && W.performance ? installClock({ seed: o.random }) : null;
  if (clock) undo.push(() => clock.restore());
  sessions++; undo.push(() => sessions--);
  return {
    renderer, canvas, ss, RW, RH, clock,
    // the page's live loop had one real requestAnimationFrame pending: let it fire now (into the virtual clock) rather than in the middle of the film
    settle() { return new Promise((r) => { let done = false; const fin = (ts) => { if (!done) { done = true; if (clock && ts) clock.rebase(ts); setTimeout(r, 0); } }; if (clock && clock.realRaf) clock.realRaf.call(W, fin); setTimeout(fin, 120); }); },
    // a page loop run on the virtual clock must not see time go backwards when it is back on real time: wait out the lead of a faster-than-real-time render
    async catchUp() { const a = clock ? clock.ahead() : 0; if (a > -40) await sleepReal(a + 40); },   // + the next real frame's start time, which is in the past
    close() { while (undo.length) { try { undo.pop()(); } catch (e) { console.warn('recorder restore:', e); } } },
  };
}

// ---------------------------------------------------------------------------------------------------------------- recorder
export function createRecorder(opts = {}) {
  const o = { fps: 30, duration: 5, start: 0, format: 'auto', quality: 'high', keyframeInterval: 2, supersample: 1, motionBlur: 0, shutter: 180, transparent: false,
    dither: true, audioBitrate: 192000, warmup: 0, name: 'render', ...opts };
  if (opts.quality && typeof opts.quality === 'object') { o.quality = 'high'; o.governor = opts.quality; }
  let resolveR, rejectR; const result = new Promise((a, b) => { resolveR = a; rejectR = b; }); result.catch(() => {});
  let started = false, cancelled = false;
  const warnings = [];
  const warn = (m) => { warnings.push(m); console.warn('recorder: ' + m); };
  const rec = {
    state: 'idle', progress: 0, onProgress: o.onProgress || null, info: null, warnings, result, blob: null,
    clock: { time: o.start, dt: 0, frame: 0, recording: false },
    start() { if (!started) { started = true; run().then((b) => { rec.blob = b; rec.state = 'done'; resolveR(b); }, (e) => { rec.state = cancelled ? 'cancelled' : 'error'; rejectR(e); }); } return result; },
    cancel() { cancelled = true; if (!started) { started = true; rec.state = 'cancelled'; rejectR(abortError()); } },
    async download(name) { const b = await result; downloadBlob(b, `${name || o.name}.${extOf(rec.info, b)}`); return b; },
    still(t = o.start, so = {}) { return renderStill({ ...o, quality: o.governor, ...so, t }); },
  };

  async function run() {
    rec.state = 'recording';
    const fps = o.fps, frames = Math.max(1, Math.round(o.frames ?? o.duration * fps)), seconds = frames / fps;
    let width = Math.max(2, (o.width || 1920) & ~1), height = Math.max(2, (o.height || 1080) & ~1);
    if (width !== o.width || height !== o.height) warn(`size rounded to ${width}x${height} (video needs even sizes)`);
    const bitrate = o.bitrate || Math.max(1e6, Math.round(width * height * fps * (QUALITY_BPP[o.quality] || QUALITY_BPP.high)));
    // choose the format
    let fmt = String(o.format).toLowerCase(); if (fmt === 'png' || fmt === 'png-sequence' || fmt === 'png_sequence') fmt = 'png';
    let vcfg = null, kind = null;
    if (o.transparent && (fmt === 'auto' || fmt === 'mp4')) {   // alpha: a WebM (the alpha plane is a second VP9 / VP8 stream), else PNGs; H.264 MP4 has none
      if (fmt === 'mp4') warn('transparent: MP4 (H.264) has no alpha, writing a WebM with alpha instead');
      fmt = HAS_VE && (await videoConfig('vp9', width, height, fps, bitrate) || await videoConfig('vp8', width, height, fps, bitrate)) ? 'webm' : 'png';
    }
    if (fmt === 'auto' || fmt === 'mp4') { vcfg = await videoConfig('avc', width, height, fps, bitrate, false); if (vcfg) { fmt = 'mp4'; kind = 'avc'; } else if (fmt === 'mp4') { warn('this browser cannot encode H.264: writing WebM instead'); fmt = 'webm'; } else fmt = 'webm'; }
    if (fmt === 'webm' && !vcfg) {
      for (const k of o.codec === 'vp8' ? ['vp8', 'vp9'] : ['vp9', 'vp8']) { vcfg = await videoConfig(k, width, height, fps, bitrate); if (vcfg) { kind = k; break; } }
      if (!vcfg) { warn('no WebCodecs video encoder: falling back to MediaRecorder (real-time paced)'); fmt = 'mediarecorder'; }
    }
    if (fmt === 'mediarecorder' && typeof MediaRecorder === 'undefined') { warn('no MediaRecorder either: writing a PNG sequence'); fmt = 'png'; }
    if (!['mp4', 'webm', 'mediarecorder', 'png'].includes(fmt)) throw new Error(`recorder: unknown format "${o.format}" (auto, mp4, webm, png-sequence, mediarecorder)`);
    // audio first: a failure shows before the long render
    let audioBuf = null, audioEnc = null, audioCodec = null;
    if (o.audio) {
      audioBuf = await resolveAudio(o.audio, seconds, 48000);
      if (fmt === 'mp4' || fmt === 'webm') {
        audioCodec = fmt === 'mp4' && await audioSupported('mp4a.40.2', 48000, o.audioBitrate) ? 'aac' : await audioSupported('opus', 48000, o.audioBitrate) ? 'opus' : null;
        if (audioCodec) {
          audioEnc = await encodeAudio(audioBuf, audioCodec === 'aac' ? 'mp4a.40.2' : 'opus', o.audioBitrate);
          audioEnc.length = audioBuf.length; audioEnc.priming = audioCodec === 'aac' ? await measurePriming('mp4a.40.2', o.audioBitrate) : 0;
        }
        else warn('no audio encoder: the video is silent');
      } else if (fmt === 'mediarecorder') warn('the MediaRecorder fallback records no soundtrack');
    }
    if (o.ready) await o.ready;
    const ses = openSession({ ...o, quality: o.governor }, width, height, warn);
    rec.info = { format: fmt, codec: vcfg ? vcfg.codec : fmt === 'png' ? 'png' : null, audioCodec, width, height, fps, frames, duration: seconds, bitrate: fmt === 'png' ? null : bitrate,
      supersample: ses.ss, renderWidth: ses.RW, renderHeight: ses.RH, motionBlur: Math.max(1, o.motionBlur | 0), compositor: null, mime: null, warnings };
    let comp = null, sink = null;
    try {
      comp = createCompositor(width, height, { transparent: o.transparent, dither: o.dither }); rec.info.compositor = comp.kind;
      if (fmt === 'webm' && o.transparent && !comp.matte) { warn('transparent: no WebGL2 to split off the alpha matte, writing a PNG sequence'); fmt = rec.info.format = 'png'; rec.info.codec = 'png'; }
      sink = fmt === 'png' ? pngSink(comp, o, audioBuf) : fmt === 'mediarecorder' ? mrSink(comp, fps, bitrate, frames) : wcSink(comp, fmt, kind, vcfg, fps, o.keyframeInterval, audioEnc, audioCodec, o.audioBitrate, seconds);
      const N = Math.max(1, o.motionBlur | 0), shutter = Math.max(0, Math.min(360, o.shutter)) / 360;
      let prevT = null;
      const draw = async (t) => {
        const dt = prevT == null ? 0 : t - prevT; prevT = t;
        if (ses.clock) ses.clock.set(t - o.start);
        Object.assign(rec.clock, { time: t, dt, recording: true });
        if (o.clock) Object.assign(o.clock, { time: t, dt, frame: rec.clock.frame, recording: true });
        if (o.beforeFrame) o.beforeFrame(t, dt);
        if (o.render) { const r = o.render(t, dt); if (r && typeof r.then === 'function') await r; }
        else if (ses.clock && !ses.clock.flush() && !noLoop) { noLoop = true; warn('the page queued no requestAnimationFrame / setAnimationLoop callback, so nothing new was drawn: pass render(t, dt) that draws the frame'); }
        return layers.length ? flatten() : ses.canvas;
      };
      // other canvases drawn over the main one (a game.js overlay HUD): flattened onto a copy before compositing
      let noLoop = false; const layers = (o.layers || []).filter((c) => c && c !== ses.canvas); let flat = null;
      const flatten = () => {
        if (!flat) { flat = document.createElement('canvas'); flat.width = ses.canvas.width; flat.height = ses.canvas.height; }
        const x = flat.getContext('2d'); x.clearRect(0, 0, flat.width, flat.height); x.drawImage(ses.canvas, 0, 0);
        for (const l of layers) x.drawImage(l, 0, 0, flat.width, flat.height);
        return flat;
      };
      await ses.settle();
      for (let i = 0; i < (o.warmup | 0); i++) { await draw(o.start); prevT = null; await yieldTask(); }
      const t0 = ses.clock ? ses.clock.realNow() : Date.now();
      for (let f = 0; f < frames; f++) {
        if (cancelled) throw abortError();
        rec.clock.frame = f;
        comp.begin();
        for (let s = 0; s < N; s++) comp.add(await draw(o.start + (f + (N > 1 ? s / N * shutter : 0)) / fps), 1 / N);
        comp.resolve(f);
        if (f === 0 && comp.peek) checkFirstFrame(comp.peek(), o, warn);
        if (o.onFrame) o.onFrame(f, comp.canvas);
        await sink.frame(f);
        rec.progress = (f + 1) / frames;
        if (rec.onProgress) { const el = ((ses.clock ? ses.clock.realNow() : Date.now()) - t0) / 1000; rec.onProgress(rec.progress, { frame: f + 1, frames, fps: (f + 1) / Math.max(1e-3, el), eta: el / (f + 1) * (frames - f - 1), elapsed: el }); }
        await yieldTask();
      }
    } catch (e) {
      if (sink && sink.abort) sink.abort();
      throw e;
    } finally {
      rec.clock.recording = false; if (o.clock) o.clock.recording = false;
      await ses.catchUp(); ses.close();
      if (comp) setTimeout(() => comp.dispose(), 0);
    }
    const blob = await sink.finish();
    rec.info.mime = blob.type; rec.info.bytes = blob.size;
    return blob;
  }

  function wcSink(comp, fmt, kind, cfg, fps, kfi, audioEnc, audioCodec, audioBitrate, seconds) {
    const chunks = []; let decoderConfig = null, err = null;
    const enc = new VideoEncoder({ output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); chunks.push({ data: d, ts: c.timestamp, key: c.type === 'key' }); if (m && m.decoderConfig) decoderConfig = m.decoderConfig; }, error: (e) => { err = e; } });
    enc.configure(cfg);
    // alpha (WebM): browsers' encoders drop it, so the matte (alpha as grey) is encoded by a second encoder and muxed as each block's BlockAdditional, the WebM alpha layout
    const mattes = new Map(), menc = fmt === 'webm' && o.transparent ? new VideoEncoder({ output: (c) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); mattes.set(c.timestamp, { data: d, key: c.type === 'key' }); }, error: (e) => { err = e; } }) : null;
    if (menc) menc.configure(cfg);
    const kEvery = Math.max(1, Math.round(kfi * fps)), fdur = 1e6 / fps;
    return {
      async frame(f) {
        if (err) throw err;
        const at = { timestamp: Math.round(f * fdur), duration: Math.round(fdur), alpha: 'discard' }, key = { keyFrame: f % kEvery === 0 };
        const vf = new VideoFrame(comp.canvas, at); enc.encode(vf, key); vf.close();
        if (menc) { const { alpha, ...init } = at, mf = comp.matte(init); menc.encode(mf, key); mf.close(); }
        while (enc.encodeQueueSize > 3 || (menc && menc.encodeQueueSize > 3)) await ('ondequeue' in enc ? new Promise((r) => enc.addEventListener('dequeue', r, { once: true })) : yieldTask());   // not timers: a background tab keeps full speed
      },
      abort() { for (const e of [enc, menc]) try { if (e) e.close(); } catch { /* closed */ } },
      async finish() {
        await enc.flush(); enc.close(); if (menc) { await menc.flush(); menc.close(); } if (err) throw err;
        if (fmt === 'mp4') {
          if (!decoderConfig || !decoderConfig.description) throw new Error('recorder: the H.264 encoder gave no avcC description');
          const ts = Number.isInteger(90000 / fps) ? 90000 : Math.round(fps * 1000);
          const video = { codec: cfg.codec, width: cfg.width, height: cfg.height, timescale: ts, description: decoderConfig.description, colorSpace: decoderConfig.colorSpace, frameDuration: Math.round(ts / fps),
            samples: chunks.map((c) => ({ data: c.data, pts: Math.round(c.ts * ts / 1e6), key: c.key })) };
          let audio = null;
          if (audioEnc && audioEnc.chunks.length) {
            const sr = 48000, ticks = audioEnc.chunks.map((c) => Math.round(c.ts * sr / 1e6));
            const last = audioEnc.chunks[audioEnc.chunks.length - 1];
            audio = { codec: audioCodec, sampleRate: sr, channels: 2, bitrate: audioBitrate, description: audioEnc.config && audioEnc.config.description, priming: audioEnc.priming, length: audioEnc.length,
              samples: audioEnc.chunks.map((c, i) => ({ data: c.data, duration: i + 1 < ticks.length ? ticks[i + 1] - ticks[i] : Math.max(1, Math.round((last.dur || 20000) * sr / 1e6)) })) };
          }
          return muxMP4({ video, audio });
        }
        if (menc) for (const c of chunks) { const m = mattes.get(c.ts); c.alpha = m ? m.data : null; if (m && m.key !== c.key) warn(`alpha: the matte's keyframes differ from the picture's at ${c.ts / 1e6} s (seeking there may show a wrong alpha)`); }
        const video = { codecId: kind === 'vp9' ? 'V_VP9' : 'V_VP8', width: cfg.width, height: cfg.height, alpha: !!menc, frames: chunks };
        let audio = null;
        if (audioEnc && audioEnc.chunks.length) {
          let head = audioEnc.config && audioEnc.config.description ? bytesOf(audioEnc.config.description) : null;
          if (!head || head.length < 19) head = cat([ascii('OpusHead'), u8(1), u8(2), le(312, 2), le(48000, 4), le(0, 2), u8(0)]);
          const preSkip = head[10] | (head[11] << 8);
          audio = { codecId: 'A_OPUS', sampleRate: 48000, channels: 2, private: head, delay: preSkip / 48000 * 1e9, frames: audioEnc.chunks.map((c) => ({ data: c.data, ts: c.ts })) };
        }
        return muxWebM({ video, audio, duration: seconds * 1e6 });
      },
    };
  }
  function pngSink(comp, oo, audioBuf) {
    const files = []; const pad = String(Math.max(1, Math.round(oo.frames ?? oo.duration * oo.fps)) - 1).length;
    return {
      async frame(f) {
        const blob = await canvasBlob(comp.canvas, 'image/png'); const name = `frame_${String(f).padStart(Math.max(5, pad), '0')}.png`;
        if (oo.directory) { const fh = await oo.directory.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(blob); await w.close(); } else files.push({ name, data: blob });
      },
      async finish() {
        if (audioBuf) { const wav = encodeWAV(audioBuf); if (oo.directory) { const fh = await oo.directory.getFileHandle('audio.wav', { create: true }); const w = await fh.createWritable(); await w.write(wav); await w.close(); } else files.push({ name: 'audio.wav', data: wav }); }
        if (oo.directory) return new Blob([JSON.stringify({ frames: files.length, fps: oo.fps })], { type: 'application/json' });
        return zipStore(files);
      },
    };
  }
  function mrSink(comp, fps, bitrate, frames) {
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const stream = comp.canvas.captureStream(0), track = stream.getVideoTracks()[0];
    const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate }); const parts = [];
    mr.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
    let begun = false;
    // paused while each frame renders, so the file's timing is 1 / fps per frame however slow the render is
    return {
      async frame() {
        if (!begun) { mr.start(); begun = true; } else mr.resume();
        if (track.requestFrame) track.requestFrame();
        await sleepReal(1000 / fps); mr.pause();
      },
      abort() { try { mr.stop(); } catch { /* stopped */ } },
      async finish() {
        const b = await new Promise((res) => { mr.onstop = () => res(new Blob(parts, { type: mime.split(';')[0] || 'video/webm' })); mr.resume(); mr.stop(); track.stop(); });
        return b.type.includes('webm') ? remuxRecorded(b, fps, frames, warn) : b;
      },
    };
  }
  return rec;
}

// a black or empty first frame is almost always a setup mistake: say what to check instead of writing a black film
function checkFirstFrame({ luma, alpha }, o, warn) {
  if (o.transparent ? alpha === 0 : luma < 3) warn(`frame 0 is ${o.transparent ? 'fully transparent' : 'black'}. Check: render(t, dt) draws the frame (renderer.render(scene, camera) or post.render(dt), last, after any await); ` +
    'the camera looks at the scene (camera position / lookAt, near / far); there is light (createSky, or lights) and exposure (renderer.toneMappingExposure); a fade (sequence.js fade) is not at black at t = start.');
}

const abortError = () => { const e = new Error('recorder: cancelled'); e.name = 'AbortError'; return e; };
const extOf = (info, b) => (info && info.format === 'png' ? 'zip' : (b && b.type.includes('mp4')) ? 'mp4' : (b && b.type.includes('zip')) ? 'zip' : 'webm');
function canvasBlob(canvas, type = 'image/png', quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('recorder: canvas.toBlob failed'))), type, quality));
}
function downloadBlob(blob, name) {
  if (!HAS_DOC) return;
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------------------------------------------------------------------------------------------------------------- stills, turntable
/** renderStill({ renderer | canvas, render, camera, post, scene, t, width, height, supersample: 2, transparent, type: 'image/png', imageQuality, prerun, fps }) -> Promise<Blob> */
export async function renderStill(opts = {}) {
  const o = { t: 0, start: 0, fps: 30, supersample: 2, type: 'image/png', dither: true, ...opts };
  const canvas = o.renderer ? o.renderer.domElement : o.canvas;
  if (!canvas) throw new Error('renderStill: pass renderer (three.js) or canvas');
  const width = Math.max(1, o.width || canvas.width), height = Math.max(1, o.height || canvas.height);
  if (o.ready) await o.ready;
  const ses = openSession({ ...o, quality: o.quality && typeof o.quality === 'object' ? o.quality : undefined }, width, height, (m) => console.warn('renderStill: ' + m));
  let comp = null;
  try {
    await ses.settle();
    comp = createCompositor(width, height, { transparent: o.transparent, dither: o.dither });
    const draw = async (t, dt) => { if (ses.clock) ses.clock.set(t - o.start); if (o.render) { const r = o.render(t, dt); if (r && typeof r.then === 'function') await r; } else if (ses.clock) ses.clock.flush(); };
    if (o.prerun) { let prev = o.start; await draw(o.start, 0); for (let i = 1; o.start + i / o.fps < o.t - 1e-9; i++) { const t = o.start + i / o.fps; await draw(t, t - prev); prev = t; } await draw(o.t, o.t - prev); }
    else await draw(o.t, 0);
    comp.begin(); comp.add(ses.canvas, 1); comp.resolve(0);
    checkFirstFrame(comp.peek(), o, (m) => console.warn('renderStill: ' + m));
    return await canvasBlob(comp.canvas, o.type, o.imageQuality);
  } finally {
    await ses.catchUp(); ses.close();
    if (comp) setTimeout(() => comp.dispose(), 0);
  }
}

/** turntable({ camera, target, radius: 8, height: 2, lookHeight: 0, turns: 1, duration: 8, startAngle: 0, ease: 'linear' | 'inOut', bob: 0, dolly: 0 }) -> pose(t) */
export function turntable({ camera, target = [0, 0, 0], radius = 8, height = 2, lookHeight = 0, turns = 1, duration = 8, startAngle = 0, ease = 'linear', bob = 0, dolly = 0 } = {}) {
  if (!camera) throw new Error('turntable: pass camera');
  const E = { linear: (x) => x, inOut: (x) => x * x * (3 - 2 * x), in: (x) => x * x, out: (x) => 1 - (1 - x) * (1 - x) };
  const e = typeof ease === 'function' ? ease : E[ease] || E.linear;
  const at = (t) => {
    const v = typeof target === 'function' ? target(t) : target;
    if (v && v.isObject3D) { v.updateWorldMatrix(true, false); const m = v.matrixWorld.elements; return { x: m[12], y: m[13], z: m[14] }; }
    if (Array.isArray(v)) return { x: v[0], y: v[1], z: v[2] };
    return v && v.position && !('x' in v) ? v.position : v || { x: 0, y: 0, z: 0 };
  };
  return (t) => {
    const u = e(Math.min(1, Math.max(0, t / duration))), a = startAngle + u * turns * Math.PI * 2, c = at(t), r = radius + dolly * u;
    camera.position.set(c.x + Math.sin(a) * r, c.y + height + bob * Math.sin(u * Math.PI * 2), c.z + Math.cos(a) * r);
    camera.lookAt(c.x, c.y + lookHeight, c.z);
    return camera;
  };
}

// ---------------------------------------------------------------------------------------------------------------- gameplay replay
const INPUT_EVENTS = ['keydown', 'keyup', 'pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'wheel', 'blur'];
/** recordGameplay({ hook: window.game, target: window, fixedStep: 1/60 }) -> { log, stop() -> log } (start it at load: step 0) */
export function recordGameplay({ hook = W.game, target = W, fixedStep = 1 / 60 } = {}) {
  if (!hook || typeof hook.step !== 'function') throw new Error('recordGameplay: needs window.game from testhook.js exposeGame (over a game.js createGame)');
  const log = { version: 1, seed: hook.seed, url: W.location ? W.location.href : '', start: hook.frame, fixedStep, events: [] };
  if (log.start) console.warn(`recordGameplay: started at step ${log.start}: a replay starts at load (step 0), so begin recording when the page loads`);
  const fn = (e) => {
    if (e.__lensReplay) return;
    const r = { f: hook.frame, type: e.type };
    if (e.type.startsWith('key')) Object.assign(r, { code: e.code, key: e.key, repeat: e.repeat });
    else if (e.type !== 'blur') Object.assign(r, { x: e.clientX, y: e.clientY, button: e.button, buttons: e.buttons, pointerType: e.pointerType, pointerId: e.pointerId, mx: e.movementX || 0, my: e.movementY || 0 }, e.type === 'wheel' ? { dx: e.deltaX, dy: e.deltaY } : {});
    log.events.push(r);
  };
  for (const k of INPUT_EVENTS) target.addEventListener(k, fn, { capture: true, passive: true });
  return { log, stop() { for (const k of INPUT_EVENTS) target.removeEventListener(k, fn, { capture: true }); log.frames = hook.frame; return log; } };
}
/** replayGameplay(log, { hook: window.game, fixedStep }) -> render(t, dt) for createRecorder: steps the paused game to t, firing the logged inputs at their steps. */
export function replayGameplay(log, { hook = W.game, fixedStep = log.fixedStep || 1 / 60 } = {}) {
  if (!hook || typeof hook.step !== 'function') throw new Error('replayGameplay: needs window.game from testhook.js exposeGame');
  if (log.seed != null && hook.seed != null && log.seed !== hook.seed) console.warn(`replayGameplay: the log was made with seed ${log.seed}, this page runs seed ${hook.seed}: open it with ?seed=${log.seed}&paused=1`);
  const ev = log.events || []; let i = 0, ticks = 0;
  const fire = (r) => {
    const base = { bubbles: true, cancelable: true, composed: true }; let e;
    if (r.type === 'blur') { W.dispatchEvent(new FocusEvent('blur')); return; }
    if (r.type.startsWith('key')) e = new KeyboardEvent(r.type, { ...base, code: r.code, key: r.key, repeat: r.repeat });
    else if (r.type === 'wheel') e = new WheelEvent('wheel', { ...base, clientX: r.x, clientY: r.y, deltaX: r.dx || 0, deltaY: r.dy || 0 });
    else e = new (typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent)(r.type, { ...base, clientX: r.x, clientY: r.y, button: r.button, buttons: r.buttons, pointerType: r.pointerType || 'mouse', pointerId: r.pointerId ?? 1, isPrimary: true, movementX: r.mx, movementY: r.my });
    e.__lensReplay = true;
    const to = r.type.startsWith('key') ? (document.activeElement || document.body) : (document.elementFromPoint(r.x, r.y) || document.body);
    to.dispatchEvent(e);
  };
  hook.pause();
  return (t) => {
    const target = Math.round(t / fixedStep); let drew = false;
    // past the logged run's last step the film holds its final frame (the run ended there)
    while (ticks < target && (log.frames == null || hook.frame < log.frames)) { while (i < ev.length && ev[i].f <= hook.frame) fire(ev[i++]); hook.step(1); ticks++; drew = true; }
    if (!drew) hook.step(0);   // redraw: step(0) draws without advancing
  };
}

// ---------------------------------------------------------------------------------------------------------------- panel
const RES = { '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '4k': [3840, 2160] };
const PANEL_CSS = `.lgr{position:fixed;z-index:9000;width:260px;padding:14px 14px 12px;box-sizing:border-box;font:13px/1.35 var(--r-font,system-ui,sans-serif);color:var(--r-fg,#eef);
background:var(--r-panel,rgba(18,18,28,.88));border:1px solid var(--r-line,rgba(255,255,255,.14));border-radius:var(--r-radius,12px);box-shadow:0 12px 40px rgba(0,0,0,.45);
-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}.lgr[hidden]{display:none}
.lgr h3{margin:0 0 10px;font-size:14px;letter-spacing:.04em;font-weight:650;display:flex;justify-content:space-between;align-items:center}
.lgr h3 button{background:none;border:0;color:var(--r-muted,#99a);font-size:16px;cursor:pointer;padding:0 2px}
.lgr label{display:grid;grid-template-columns:86px 1fr;align-items:center;gap:8px;margin:6px 0;color:var(--r-muted,#aab)}
.lgr select,.lgr input[type=number]{width:100%;box-sizing:border-box;background:var(--r-trough,rgba(255,255,255,.08));color:var(--r-fg,#eef);border:1px solid var(--r-line,rgba(255,255,255,.14));border-radius:6px;padding:4px 6px;font:inherit}
.lgr input[type=checkbox]{justify-self:start;accent-color:var(--r-accent,#ffd23f)}
.lgr .bar{height:6px;border-radius:3px;background:var(--r-trough,rgba(255,255,255,.1));overflow:hidden;margin:10px 0 6px}.lgr .bar i{display:block;height:100%;width:0;background:var(--r-accent,#ffd23f);transition:width .15s}
.lgr .st{min-height:1.3em;font-size:12px;color:var(--r-muted,#aab);font-variant-numeric:tabular-nums}
.lgr .row{display:flex;gap:8px;margin-top:8px}.lgr .row button{flex:1;padding:7px 0;border-radius:7px;border:1px solid var(--r-line,rgba(255,255,255,.16));background:var(--r-trough,rgba(255,255,255,.08));color:var(--r-fg,#eef);font:600 13px/1 inherit;cursor:pointer}
.lgr .row button.go{background:var(--r-accent,#ffd23f);color:var(--r-on,#111);border-color:transparent}.lgr .row button:disabled{opacity:.45;cursor:default}`;
/** createRecorderPanel({ ...createRecorder options, duration: 10, fps: 60, resolution: '1080p', format: 'auto', parent, corner: 'bottom-right', open: true, title: 'Render video' }) */
export function createRecorderPanel(opts = {}) {
  if (!HAS_DOC) throw new Error('createRecorderPanel: needs a DOM');
  const o = { duration: 10, fps: 60, resolution: '1080p', format: 'auto', corner: 'bottom-right', open: true, title: 'Render video', parent: document.body, ...opts };
  if (!document.getElementById('lgr-css')) { const st = document.createElement('style'); st.id = 'lgr-css'; st.textContent = PANEL_CSS; document.head.appendChild(st); }
  const root = document.createElement('div'); root.className = 'lgr'; root.hidden = !o.open;
  const [v, hz] = o.corner.split('-'); root.style[v] = '16px'; root.style[hz] = '16px';
  const sel = (name, options, val) => `<select data-k="${name}">${options.map(([k, t]) => `<option value="${k}"${String(k) === String(val) ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  root.innerHTML = `<h3><span>${o.title}</span><button data-a="x" title="Close">×</button></h3>
<label>Resolution ${sel('res', [['720p', '1280 × 720'], ['1080p', '1920 × 1080'], ['1440p', '2560 × 1440'], ['4k', '3840 × 2160 (4K)'], ['window', 'Window size']], o.resolution)}</label>
<label>Frame rate ${sel('fps', [[24, '24 fps'], [30, '30 fps'], [60, '60 fps']], o.fps)}</label>
<label>Length (s)<input type="number" data-k="dur" min="0.5" step="0.5" value="${o.duration}"></label>
<label>Format ${sel('fmt', [['auto', 'Auto (MP4 if possible)'], ['mp4', 'MP4 · H.264'], ['webm', 'WebM · VP9'], ['png-sequence', 'PNG sequence (zip)']], o.format)}</label>
<label>Quality ${sel('q', [['1', 'Standard'], ['2', 'High (2× supersample)'], ['3', 'Max (3× supersample)']], o.supersample || 2)}</label>
<label>Motion blur <input type="checkbox" data-k="mb"${o.motionBlur ? ' checked' : ''}></label>
<div class="bar"><i></i></div><div class="st">Ready</div>
<div class="row"><button class="go" data-a="go">Render</button><button data-a="dl" disabled>Download</button></div>`;
  o.parent.appendChild(root);
  const q = (s) => root.querySelector(s), bar = q('.bar i'), st = q('.st'), go = q('[data-a=go]'), dl = q('[data-a=dl]');
  const theme = () => { const u = document.querySelector('.lgu'); if (!u) return; const cs = getComputedStyle(u); for (const k of ['accent', 'on', 'fg', 'muted', 'panel', 'line', 'font', 'radius', 'trough']) { const val = cs.getPropertyValue('--u-' + k).trim(); if (val) root.style.setProperty('--r-' + k, val); } };
  const panel = {
    element: root, recorder: null,
    open() { theme(); root.hidden = false; }, close() { root.hidden = true; }, toggle() { root.hidden ? panel.open() : panel.close(); },
    render() {
      if (panel.recorder && panel.recorder.state === 'recording') { panel.recorder.cancel(); return panel.recorder.result; }
      const val = (k) => q(`[data-k=${k}]`); const res = val('res').value;
      const canvas = o.renderer ? o.renderer.domElement : o.canvas;
      const [w, h] = RES[res] || [canvas.clientWidth * (W.devicePixelRatio || 1), canvas.clientHeight * (W.devicePixelRatio || 1)].map(Math.round);
      const fps = +val('fps').value, mb = val('mb').checked;
      const rec = panel.recorder = createRecorder({ ...o, width: w, height: h, fps, duration: +val('dur').value || o.duration, format: val('fmt').value, supersample: +val('q').value, motionBlur: mb ? (o.motionBlur || 8) : 0 });
      go.textContent = 'Cancel'; dl.disabled = true; bar.style.width = '0';
      rec.onProgress = (p, s) => { bar.style.width = (p * 100).toFixed(1) + '%'; st.textContent = `${s.frame} / ${s.frames} · ${s.fps.toFixed(1)} fps · ${Math.ceil(s.eta)} s left`; };
      const done = rec.start();
      done.then((b) => { st.textContent = `${rec.info.format.toUpperCase()} · ${rec.info.codec} · ${(b.size / 1048576).toFixed(1)} MB`; dl.disabled = false; },
        (e) => { st.textContent = e.name === 'AbortError' ? 'Cancelled' : 'Failed: ' + e.message; }).finally(() => { go.textContent = 'Render'; });
      return done;
    },
    dispose() { if (panel.recorder) panel.recorder.cancel(); root.remove(); },
  };
  root.addEventListener('click', (e) => { const a = e.target.dataset && e.target.dataset.a; if (a === 'x') panel.close(); else if (a === 'go') panel.render(); else if (a === 'dl' && panel.recorder) panel.recorder.download(o.name); });
  if (o.open) theme();
  return panel;
}

// ---------------------------------------------------------------------------------------------------------------- one-call gameplay clip
const visibleCanvases = () => [...document.querySelectorAll('canvas')].map((c) => ({ c, r: c.getBoundingClientRect() })).filter(({ c, r }) => r.width > 8 && r.height > 8 && getComputedStyle(c).visibility !== 'hidden' && getComputedStyle(c).display !== 'none');
/** recordClip({ seconds: 5, fps: 30, width, height, inputs: [{ at, key | action, for }], canvas | renderer, camera, post, layers, render, format, name, download }) -> { blob, info, warnings, download(name) } */
export async function recordClip(opts = {}) {
  if (!HAS_DOC) throw new Error('recordClip: needs a page');
  const o = { seconds: 5, fps: 30, format: 'auto', name: 'clip', ...opts };
  const all = visibleCanvases();
  const main = o.canvas || (o.renderer && o.renderer.domElement) || (all.sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0] || {}).c;
  if (!main) throw new Error('recordClip: no visible canvas on the page: pass canvas or renderer');
  const mr = main.getBoundingClientRect();
  // canvases lying over the main one (a game.js overlay HUD) are filmed with it
  const layers = o.layers ?? all.filter(({ c, r }) => c !== main && r.width * r.height > 0.8 * mr.width * mr.height && Math.abs(r.left - mr.left) < 4 && Math.abs(r.top - mr.top) < 4).map(({ c }) => c);
  let { width, height } = o;
  if (!width || !height) { const cw = o.renderer ? mr.width * (W.devicePixelRatio || 1) : main.width, ch = o.renderer ? mr.height * (W.devicePixelRatio || 1) : main.height; const k = Math.min(1, 1920 / cw, 1080 / ch); width = Math.round(cw * k); height = Math.round(ch * k); }
  // scripted input: window.game actions (testhook.js) or KeyboardEvent codes, pressed at `at` and released after `for` seconds
  const hook = W.game && typeof W.game.state === 'function' ? W.game : null; const evs = [];
  for (const i of o.inputs || []) { evs.push({ t: i.at || 0, down: true, i }); evs.push({ t: (i.at || 0) + (i.for ?? 0.1), down: false, i }); }
  evs.sort((a, b) => a.t - b.t); let k = 0;
  const fire = ({ down, i }) => {
    if (i.action && hook) { try { hook.hold(i.action, down); } catch (e) { console.warn('recordClip: window.game.hold failed (exposeGame needs input):', e.message); } return; }
    if (i.key) { const e = new KeyboardEvent(down ? 'keydown' : 'keyup', { code: i.key, key: i.key.replace(/^Key/, '').toLowerCase(), bubbles: true, cancelable: true }); (document.activeElement || document.body).dispatchEvent(e); }
  };
  const beforeFrame = (t) => { while (k < evs.length && evs[k].t <= t - (o.start || 0) + 1e-9) fire(evs[k++]); if (o.beforeFrame) o.beforeFrame(t); };
  if (hook && hook.paused && o.resume !== false) hook.resume();
  const rec = createRecorder({ ...o, canvas: o.renderer ? undefined : main, width, height, duration: o.seconds, layers, beforeFrame });
  const blob = await rec.start();
  for (; k < evs.length; k++) if (!evs[k].down) fire(evs[k]);   // nothing stays held after the clip
  const out = { blob, info: rec.info, warnings: rec.warnings, download: (name) => downloadBlob(blob, `${name || o.name}.${extOf(rec.info, blob)}`) };
  if (o.download) out.download();
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- replay buffer (instant replay)
/** createReplayBuffer({ renderer | canvas, seconds: 10, fps: 30, width, height, format: 'auto' | 'mp4' | 'webm', bitrate, keyframeInterval: 0.5, layers }) -> { start() -> Promise<rb>, stop(), save() -> Promise<Blob>, info, state } */
export function createReplayBuffer(opts = {}) {
  if (!HAS_DOC || !HAS_VE || !REAL_RAF) throw new Error('createReplayBuffer: needs a page with WebCodecs (VideoEncoder)');
  const o = { seconds: 10, fps: 30, format: 'auto', layers: [], keyframeInterval: 0.5, ...opts };
  const src = o.renderer ? o.renderer.domElement : o.canvas; if (!src) throw new Error('createReplayBuffer: pass renderer or canvas');
  const k = Math.min(1, 1920 / src.width, 1080 / src.height), width = Math.max(2, (o.width || Math.round(src.width * k)) & ~1), height = Math.max(2, (o.height || Math.round(src.height * k)) & ~1);
  const cv = document.createElement('canvas'); cv.width = width; cv.height = height; const x = cv.getContext('2d');
  let chunks = [], enc = null, cfg = null, kind = null, desc = null, err = null, last = -1e9, t0 = null, lastKey = -1e12, forceKey = true, run = false, raf = 0;
  const rb = { state: 'idle', info: null,
    async start() {
      if (run) return rb;
      if (!cfg) {
        const br = o.bitrate || Math.max(1e6, Math.round(width * height * o.fps * QUALITY_BPP.high));
        for (const kk of o.format === 'webm' ? ['vp9', 'vp8'] : o.format === 'mp4' ? ['avc'] : ['avc', 'vp9', 'vp8']) { cfg = await videoConfig(kk, width, height, o.fps, br); if (cfg) { kind = kk; break; } }
        if (!cfg) throw new Error('createReplayBuffer: no video encoder for ' + o.format);
        rb.info = { format: kind === 'avc' ? 'mp4' : 'webm', codec: cfg.codec, width, height, fps: o.fps, seconds: o.seconds };
      }
      enc = new VideoEncoder({ output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); chunks.push({ data: d, ts: c.timestamp, key: c.type === 'key' }); if (m && m.decoderConfig && m.decoderConfig.description) desc = m.decoderConfig.description; }, error: (e) => { err = e; } });
      enc.configure(cfg); run = true; forceKey = true; rb.state = 'buffering';
      const tick = (ts) => { if (!run) return; raf = REAL_RAF(tick); if (!sessions && ts - last >= 1000 / o.fps - 2 && enc.encodeQueueSize < 4) { last = ts; grab(ts); } };
      raf = REAL_RAF(tick); return rb;
    },
    stop() { run = false; if (raf) W.cancelAnimationFrame(raf); if (enc && enc.state !== 'closed') enc.close(); enc = null; chunks = []; t0 = null; lastKey = -1e12; rb.state = 'idle'; },
    // the last `seconds` from the keyframe at or before their start (so up to keyframeInterval more), re-timed from 0
    async save() {
      if (!enc) throw new Error('createReplayBuffer: start() it first'); await enc.flush(); forceKey = true; if (err) throw err;
      const end = chunks.length ? chunks[chunks.length - 1].ts : 0; let i = chunks.length - 1; while (i > 0 && !(chunks[i].key && chunks[i].ts <= end - o.seconds * 1e6)) i--;
      const sel = chunks.slice(Math.max(0, i)), z = sel.length ? sel[0].ts : 0; if (!sel.length) throw new Error('createReplayBuffer: nothing buffered yet');
      const fd = 1e6 / o.fps, dur = end - z + fd;
      if (kind !== 'avc') return muxWebM({ video: { codecId: kind === 'vp9' ? 'V_VP9' : 'V_VP8', width, height, frames: sel.map((c) => ({ data: c.data, ts: c.ts - z, key: c.key })) }, duration: dur });
      return muxMP4({ video: { codec: cfg.codec, width, height, timescale: 90000, description: desc, frameDuration: Math.round(90000 / o.fps), samples: sel.map((c) => ({ data: c.data, pts: Math.round((c.ts - z) * 0.09), key: c.key })) } });
    },
  };
  function grab(ts) {
    x.drawImage(src, 0, 0, width, height); for (const l of o.layers) x.drawImage(l, 0, 0, width, height);
    if (t0 == null) t0 = ts;
    const us = Math.round((ts - t0) * 1000), vf = new VideoFrame(cv, { timestamp: us, alpha: 'discard' });
    const key = forceKey || us - lastKey >= o.keyframeInterval * 1e6 - 1e3; if (key) { lastKey = us; forceKey = false; }
    enc.encode(vf, { keyFrame: key }); vf.close();
    const keep = us - (o.seconds + 1.5) * 1e6; let cut = 0; for (let j = 0; j < chunks.length && chunks[j].ts < keep; j++) if (chunks[j].key) cut = j;   // drop whole GOPs older than the window
    if (cut) chunks = chunks.slice(cut);
  }
  return rb;
}
