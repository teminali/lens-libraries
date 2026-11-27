---
name: voice
use: Before making anything speak (game characters, a talking robot, narration, voice work): real voices rendered on this computer, with lip-sync and subtitles, not the browser's robotic speech.
when: \b(voices?|voiced|voice-?over|narrat\w*|narrator|out loud|aloud|speaks?|speaking|spoken|text[- ]to[- ]speech|tts|dialogue|lip-?sync)\b
notice: speechSynthesis|SpeechSynthesisUtterance
hint: This page speaks with the browser's robotic speechSynthesis. The voice tool renders real voices on this computer, with lip-sync and subtitles: call voice.
expects: \.(wav|mp3|ogg|opus|m4a)$|voice/(manifest\.json|lines\.js)$
missing: The request asks for characters who speak, and the project has no rendered voice (no voice lines or audio files): call voice and render the lines, or say in one line why there are none.
---
How to give a game, video or app real voices:

1. Write the script first, as a JSON file of lines: `[{ "id": "boss_intro", "text": "You will not leave this place.", "voice": "george", "effect": "deep" }]`.
   - One short sentence or shout per line (under about 15 words); a speech is several lines played one after another.
   - Cast each character once and keep their voice: `node {dir}/bin/voice.mjs voices` lists the voices with how low or high each is. Give characters voices far apart.
   - An effect says where the voice is: radio or phone for comms, megaphone, echo/cave/hall for big spaces, deep or monster for creatures, whisper.
2. Render from the project's root: `node {dir}/bin/voice.mjs lines.json --out assets/voice`. It writes one WAV per line, manifest.json, lines.js (every line inside) and the player voice.js. It needs no network after the first use of a voice. Running it again after editing lines only renders the lines that changed.
3. Read what it printed: a line far longer than its words (people speak about 2.5 words a second) rambled. Change its text and render again. A FAILED line says why.
4. Play the lines with the player (its first comment has every option):
   - Load both as plain scripts before the game's own code: `<script src="assets/voice/lines.js"></script><script src="assets/voice/voice.js"></script>`. They work even when index.html is opened by a double-click, where a page cannot import modules or fetch files beside it.
   - `const voice = await createVoice()` (in a module too), then `voice.play(id, { subtitle: 'NAME' })` or `voice.say([ids])`.
   - `line.mouth()` (0..1) moves a jaw, a mouth sprite or a talking light, in time with the speech.
   - Pass `output` (the game's voice or mixer bus) and `duck` (lower the music while someone speaks).
5. Text known only at play time (a player's name, a random word) cannot be rendered ahead. Render every word of a fixed word list as its own line, or fall back to the browser's speechSynthesis for that one thing.
6. Credit the voices on the credits screen or in the README: "Voices: Kyutai Pocket TTS (CC BY 4.0)".
7. A voice like a real person's (cloning: a path to a 5-10 s WAV as the voice) needs that person's consent and Kyutai's gated weights. Never imitate a real person without it.

For a video: render the narration lines first. The manifest's seconds per line time the scenes, and mouth[] (30 a second) drives a talking character.
