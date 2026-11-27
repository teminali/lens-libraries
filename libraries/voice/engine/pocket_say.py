"""lens-voice worker: renders spoken lines to WAV files with Kyutai Pocket TTS on the CPU (bin/voice.mjs starts it; not called directly).

Reads one job (JSON) from the file named by argv[1]:
  { "out": "<folder>", "lines": [ { "id": "warn_1", "text": "...", "voice": "javert", "language": "english", "effect": "radio", "gain": 1.0 } ] }
Writes <out>/<id>.wav (24 kHz, 16-bit mono) and <out>/manifest.json, and prints one JSON line per finished line, then {"done": ...}.
A line whose text, voice, language and effect are unchanged since the last run keeps its file (re-runs are instant). One model is loaded per language and
each voice's state is cached under ~/.cache/lens-models/pocket-tts/voices, so only the first use of a voice downloads it.
"""
import hashlib, json, os, sys, time
from pathlib import Path

import numpy as np

MOUTH_FPS = 30
VOICE_CACHE = Path(os.environ.get("LENS_VOICE_CACHE", Path.home() / ".cache/lens-models/pocket-tts/voices"))


def say(obj):
    print(json.dumps(obj), flush=True)


def effect(audio, sr, name):
    """Simple voice treatments a game asks for: radio (band-limited, slightly driven), megaphone, echo (a hall or cave), deep (a lower, slower voice), whisper-quiet."""
    if not name:
        return audio
    from scipy.signal import butter, sosfilt, resample
    if name in ("radio", "phone", "megaphone"):
        lo, hi, drive = (300, 3400, 2.5) if name != "megaphone" else (500, 4500, 4.0)
        y = sosfilt(butter(4, [lo, hi], btype="band", fs=sr, output="sos"), audio)
        y = np.tanh(y * drive) / np.tanh(drive)
        return y * 0.9
    if name in ("echo", "cave", "hall"):
        y = audio.copy()
        for delay, g in ((0.09, 0.45), (0.21, 0.3), (0.37, 0.18), (0.58, 0.1)):
            d = int(delay * sr)
            y = np.concatenate([y, np.zeros(d)])
            y[d:d + len(audio)] += audio * g
        return y / max(1.0, np.abs(y).max())
    if name in ("deep", "monster"):
        f = 0.82 if name == "deep" else 0.68
        return resample(audio, int(len(audio) / f))
    if name == "whisper":
        return audio * 0.45
    raise ValueError(f"unknown effect {name} (radio, phone, megaphone, echo, cave, hall, deep, monster, whisper)")


def mouth(audio, sr):
    """How open the mouth is, 0..1, MOUTH_FPS times a second: the loudness envelope, for lip-sync and talking animations."""
    hop = sr // MOUTH_FPS
    n = max(1, len(audio) // hop)
    rms = np.sqrt(np.mean(audio[: n * hop].reshape(n, hop) ** 2, axis=1)) if len(audio) >= hop else np.array([0.0])
    top = np.percentile(rms, 95) or 1.0
    return [round(float(min(1.0, v / top)), 2) for v in rms]


def main():
    job = json.loads(Path(sys.argv[1]).read_text())
    out = Path(job["out"])
    out.mkdir(parents=True, exist_ok=True)
    man_path = out / "manifest.json"
    manifest = json.loads(man_path.read_text()) if man_path.exists() else {}
    lines_done = manifest.get("lines", {})
    import torch
    torch.set_num_threads(max(1, (os.cpu_count() or 2) - 1))
    from pocket_tts import TTSModel, export_model_state
    import scipy.io.wavfile as wavfile

    models, states = {}, {}
    sr = 24000
    t0 = time.time()
    failed = 0
    for line in job["lines"]:
        lid, text = str(line["id"]), str(line["text"]).strip()
        voice, lang, fx = str(line.get("voice") or "alba"), str(line.get("language") or "english"), line.get("effect") or ""
        key = hashlib.sha1(json.dumps([text, voice, lang, fx, line.get("gain", 1.0)]).encode()).hexdigest()[:12]
        wav = out / f"{lid}.wav"
        if lines_done.get(lid, {}).get("key") == key and wav.exists():
            say({"id": lid, "kept": True})
            continue
        try:
            if lang not in models:
                models[lang] = TTSModel.load_model(language=lang)
            m = models[lang]
            sr = m.sample_rate
            skey = (lang, voice)
            if skey not in states:
                cloned = os.path.exists(voice)
                from pocket_tts.utils.utils import _ORIGINS_OF_PREDEFINED_VOICES as BUILT_IN
                if not cloned and voice not in BUILT_IN:
                    raise ValueError(f"no voice named {voice} and no such file: a built-in voice ({', '.join(sorted(BUILT_IN))}) or a path to a WAV of someone speaking")
                cache = VOICE_CACHE / f"{lang}-{hashlib.sha1(os.path.abspath(voice).encode()).hexdigest()[:10] if cloned else voice}.safetensors"
                if cache.exists():
                    states[skey] = m.get_state_for_audio_prompt(str(cache))
                else:
                    states[skey] = m.get_state_for_audio_prompt(voice)
                    VOICE_CACHE.mkdir(parents=True, exist_ok=True)
                    export_model_state(states[skey], cache)
            t = time.time()
            audio = m.generate_audio(states[skey], text).numpy().astype(np.float64)
            audio = effect(audio, sr, fx)
            # every line at the same loudness (speech RMS about -18 dBFS), so a cast sounds even; gain then sets a line louder or softer; peaks never clip
            loud = audio[np.abs(audio) > 0.02 * (np.abs(audio).max() or 1)]
            rms = float(np.sqrt(np.mean(loud ** 2))) if len(loud) else 0.0
            audio = audio * ((0.125 / rms) if rms > 1e-5 else 1.0) * float(line.get("gain", 1.0))
            peak = np.abs(audio).max() or 1.0
            if peak > 0.98:
                audio = audio * (0.98 / peak)
            wavfile.write(wav, sr, (audio * 32767).astype(np.int16))
            secs = len(audio) / sr
            lines_done[lid] = {"file": wav.name, "text": text, "voice": voice, "language": lang, "effect": fx, "seconds": round(secs, 3), "key": key, "mouth": mouth(audio, sr)}
            say({"id": lid, "seconds": round(secs, 2), "took": round(time.time() - t, 2)})
        except Exception as e:  # one bad line does not stop the others
            failed += 1
            msg = str(e)
            if "voice cloning" in msg:
                msg = "voice cloning needs Kyutai's gated weights: accept the terms at https://huggingface.co/kyutai/pocket-tts and run `uvx hf auth login` on this computer; until then use a built-in voice (node voice.mjs voices)"
            say({"id": lid, "error": msg[:400]})
    manifest = {"engine": "Kyutai Pocket TTS (CC BY 4.0 weights: credit Kyutai)", "sampleRate": sr, "mouthFps": MOUTH_FPS, "lines": lines_done}
    man_path.write_text(json.dumps(manifest, indent=1))
    say({"done": True, "lines": len(job["lines"]), "failed": failed, "seconds": round(time.time() - t0, 1)})
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
