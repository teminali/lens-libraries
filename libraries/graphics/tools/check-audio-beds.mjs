// No-browser check of audio.js's beds: a bed plays only when the page asks for it. A page that names any bed gets just those; with none named, a light wind.
// Found 2026-11-26 (rocket bench lite_5, Gemini 3.5 Flash Lite): a launch film asked for createAudio({ wind: 0.25, coast: 0.4 }) and played jungle cicadas and
// birds too (jungle defaulted to 0.3); the owner heard birds at a rocket launch.
//   node tools/check-audio-beds.mjs          (AUDIO=<file> runs it against another copy of audio.js beside its imports)
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const { createAudio } = await import(pathToFileURL(process.env.AUDIO || path.join(here, '../src/audio.js')).href);
let bad = 0;
const ok = (name, cond, got) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : `  (got ${got})`}`); if (!cond) bad++; };
const beds = ['ocean', 'wind', 'jungle', 'rain', 'thunder', 'forest', 'coast', 'animals'];
const level = (a) => Object.fromEntries(beds.map(b => [b, a.get(b)]));
const rocket = level(createAudio({ wind: 0.25, coast: 0.4, time: 5.5, autoStart: false }));
ok('a page asking for wind and coast gets wind and coast', rocket.wind === 0.25 && rocket.coast === 0.4, JSON.stringify(rocket));
ok('and no wildlife nobody asked for (jungle, forest, animals all 0)', rocket.jungle === 0 && rocket.forest === 0 && rocket.animals === 0, JSON.stringify(rocket));
const rainOnly = level(createAudio({ rain: 0.6, autoStart: false }));
ok('a page naming only rain gets no wind either', rainOnly.rain === 0.6 && rainOnly.wind === 0, JSON.stringify(rainOnly));
const bare = level(createAudio({ autoStart: false }));
ok('with no bed named: a light wind and nothing else', bare.wind === 0.3 && beds.filter(b => b !== 'wind').every(b => bare[b] === 0), JSON.stringify(bare));
const jungle = level(createAudio({ wind: 0.35, jungle: 0.5, ocean: 0.4, autoStart: false }));
ok('the open-world recipe still gets its jungle (asked by name)', jungle.jungle === 0.5 && jungle.ocean === 0.4, JSON.stringify(jungle));
console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
