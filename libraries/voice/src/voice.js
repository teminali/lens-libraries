/**
 * lens-voice/voice.js: plays the spoken lines `voice.mjs` rendered (it copies this file next to them), with subtitles and lip-sync, in any page or game.
 * A plain script, so it works even when index.html is opened by a double-click (a file:// page cannot import modules or fetch files beside it):
 *
 *   <script src="assets/voice/lines.js"></script>   <!-- every line's sound inside (voice.mjs writes it) -->
 *   <script src="assets/voice/voice.js"></script>   <!-- this player: createVoice() everywhere, in modules too -->
 *   const voice = await createVoice();                            // loads every line
 *   const line = voice.play('boss_intro', { subtitle: 'BOSS' });  // { done: Promise, stop(), mouth() }
 *   function frame() { jaw.rotation.x = line.mouth() * 0.4; }  // 0..1 how open the mouth is now (also voice.mouth() for whatever is speaking)
 *   voice.say(['guard_1', 'guard_2']);                            // one after another; resolves when the last ends
 *
 * Options: data (the lines inside lines.js: window.LENS_VOICE_DATA, used when loaded), manifest (url, './assets/voice/manifest.json': fetched with the WAVs
 * beside it when there is no lines.js; needs a served page), context (an AudioContext to share), output (an AudioNode to play into: a mixer's voice bus;
 * default the speakers), subtitles (true: a caption bar at the bottom of the page; false: none; or an element to write into), volume (1),
 * duck (a function(on) called when speech starts and stops: lower the music under it).
 * play(id, { volume, pan (-1..1), subtitle (speaker name shown before the text), interrupt (true: stop what is speaking first), panner (a PannerNode
 * for 3D: three's PositionalAudio.panner) }). The audio context starts on the first play after a click or key press (browsers require a gesture).
 * Lines: voice.lines[id] = { text, seconds, voice, mouth[] }. voice.stop() stops everything.
 */
(function () {
async function createVoice(opts = {}) {
  // addresses joined as text where the page has no folder address (a srcdoc preview's base is about:srcdoc, where new URL() throws), as URLs elsewhere
  // the lines from lines.js when it is loaded (no fetch: works from a double-clicked file), else the manifest and the WAVs fetched from beside it
  const data = opts.data || (typeof window !== 'undefined' && window.LENS_VOICE_DATA) || null;
  const where = opts.manifest || './assets/voice/manifest.json';
  const hier = /^(https?|file):/.test(document.baseURI);
  const url = hier ? new URL(where, document.baseURI).href : where;
  const near = (file) => (hier ? new URL(file, url).href : where.replace(/[^/]*$/, '') + file);
  const manifest = data ? data.manifest : await (await fetch(url)).json();
  const bytes = async (id, l) => (data && data.audio && data.audio[id] ? Uint8Array.from(atob(data.audio[id]), (c) => c.charCodeAt(0)).buffer : (await fetch(near(l.file))).arrayBuffer());
  const ctx = opts.context || new (window.AudioContext || window.webkitAudioContext)();
  const master = ctx.createGain();
  master.gain.value = opts.volume ?? 1;
  master.connect(opts.output || ctx.destination);
  const buffers = {};
  await Promise.all(Object.entries(manifest.lines).map(async ([id, l]) => {
    try { buffers[id] = await ctx.decodeAudioData(await bytes(id, l)); } catch (e) { console.warn(`lens-voice: ${id} did not load`, e); }
  }));
  let bar = null;
  if (opts.subtitles !== false) {
    bar = opts.subtitles instanceof HTMLElement ? opts.subtitles : Object.assign(document.createElement('div'), { className: 'lens-subtitle' });
    if (!(opts.subtitles instanceof HTMLElement)) {
      Object.assign(bar.style, { position: 'fixed', left: '50%', bottom: '8%', transform: 'translateX(-50%)', maxWidth: '80vw', padding: '8px 16px', borderRadius: '6px',
        background: 'rgba(0,0,0,.6)', color: '#fff', font: '600 20px/1.35 system-ui,sans-serif', textAlign: 'center', pointerEvents: 'none', opacity: '0', transition: 'opacity .2s', zIndex: 50 });
      document.body.appendChild(bar);
    }
  }
  const playing = new Set();
  const mouthOf = (h) => {
    if (!h.on) return 0;
    const l = manifest.lines[h.id];
    const i = Math.floor((ctx.currentTime - h.t0) * (manifest.mouthFps || 30));
    return l.mouth[i] ?? 0;
  };
  function play(id, o = {}) {
    const l = manifest.lines[id];
    if (!l || !buffers[id]) { console.warn(`lens-voice: no line ${id}`); return { done: Promise.resolve(), stop() {}, mouth: () => 0 }; }
    if (o.interrupt) stop();
    ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buffers[id];
    const g = ctx.createGain();
    g.gain.value = o.volume ?? 1;
    let node = src.connect(g);
    if (o.panner) node = node.connect(o.panner);
    else if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; node = node.connect(p); }
    node.connect(master);
    const h = { id, on: true, t0: ctx.currentTime, mouth: () => mouthOf(h), stop: () => { try { src.stop(); } catch (_) {} } };
    h.done = new Promise((res) => { src.onended = () => { h.on = false; playing.delete(h); if (!playing.size) { opts.duck?.(false); if (bar && !(opts.subtitles instanceof HTMLElement)) bar.style.opacity = '0'; } res(); }; });
    playing.add(h);
    opts.duck?.(true);
    if (bar) { bar.textContent = o.subtitle ? `${o.subtitle}: ${l.text}` : l.text; bar.style.opacity = '1'; }
    src.start();
    return h;
  }
  async function say(ids, o) { for (const id of ids) await play(id, o).done; }
  function stop() { for (const h of [...playing]) h.stop(); }
  return { play, say, stop, context: ctx, output: master, lines: manifest.lines, mouth: () => Math.max(0, ...[...playing].map(mouthOf)) };
}
window.createVoice = createVoice;
window.LensVoice = { createVoice };
})();
