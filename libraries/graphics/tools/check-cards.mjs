#!/usr/bin/env node
// check-cards: every part a game reads has a card, and every card names each function the part exports with what it returns.
//
//   node tools/check-cards.mjs            SRC=<dir> checks another copy of src/
//
// A part's card is what the graphics tool answers by default (cli src/tool/graphics.ts cardOf, the same rule as cardOf below): the header's first line, its first example block
// and its API paragraph (the paragraph that starts "API:"); { full: true } gives the whole header. Alpine legs 6-11 (2026-12-07): the whole headers of 14 parts (80k chars), a
// 21k recipe and the README filled the context to the 92k compaction line in 56-178 s, two to four times before the first write; each compaction took the docs away and the
// model asked for them again one grep at a time (48-113 library look-ups a leg; the one leg that read 74k chars compacted after its first write and finished).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = process.env.SRC ? path.resolve(process.env.SRC) : path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
// the parts game legs read (traces of 2026-12-06/07); a part not listed may have a card, and is checked when it does
const REQUIRED = ['assets', 'audio', 'building', 'camera', 'collide', 'course', 'figure', 'foliage', 'game', 'gear', 'materials', 'minimap', 'particles', 'post', 'props', 'rules',
  'sfx', 'shell', 'sky', 'slide', 'terrain', 'testhook', 'trail', 'ui', 'weather'];
const MAX_CARD = 3200;

export const docOf = (text) => { const m = /^\s*\/\*\*([\s\S]*?)\*\//.exec(text); return m ? m[1].split('\n').map((l) => l.replace(/^\s*\* ?/, '')).join('\n').trim() : ''; };
/** The card of a header (null when it has no API paragraph): its first line, its first example block, its API paragraph. */
export function cardOf(doc, part) {
  const paras = doc.split(/\n\s*\n/);
  const api = paras.find((p) => /^API:/.test(p));
  if (!api) return null;
  const example = paras.slice(1).find((p) => p.split('\n').every((l) => /^\s{2,}\S/.test(l)));
  return [doc.split('\n')[0].trim(), ...(example ? ['', example] : []), '', api, '', `Every option, event and note: graphics { part: "${part}", full: true }.`].join('\n');
}
const functionsOf = (src) => [...src.matchAll(/^export\s+(?:async\s+)?(function|class|const)\s+([A-Za-z0-9_$]+)\s*(=\s*(?:async\s*)?(?:\(|function\b|[A-Za-z_$][\w$]*\s*=>))?/gm)]
  .filter((m) => m[1] !== 'const' || m[3]).map((m) => m[2]);

let pass = 0; let fail = 0;
const check = (name, ok, detail) => { if (ok) pass++; else fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  [${String(detail).slice(0, 300)}]`}`); };
const parts = fs.readdirSync(SRC).filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, '')).sort();
for (const part of parts) {
  const src = fs.readFileSync(path.join(SRC, `${part}.js`), 'utf8');
  const card = cardOf(docOf(src), part);
  if (!card) { if (REQUIRED.includes(part)) check(`${part}: has a card (an API paragraph in its header)`, false, 'no paragraph starting "API:"'); continue; }
  const api = card.slice(card.indexOf('\nAPI:'));
  const missing = functionsOf(src).filter((n) => { const at = api.search(new RegExp(`(^|[^\\w.$])${n.replace(/\$/g, '\\$')}\\(`)); return at < 0 || !/->/.test(api.slice(at, at + 700)); });
  check(`${part}: the card names each exported function with what it returns`, !missing.length, `missing or no "->": ${missing.join(', ')}`);
  check(`${part}: the card is short (${card.length} chars, at most ${MAX_CARD})`, card.length <= MAX_CARD, card.length);
  // a card is written by hand: every call it names (word followed by "(") is a word of the part's code, so it names no method the part does not have
  const code = src.slice(src.indexOf('*/') + 2);
  const invented = [...new Set([...api.matchAll(/([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]))].filter((w) => w !== 'Promise' && !new RegExp(`\\b${w.replace(/\$/g, '\\$')}\\b`).test(code));
  check(`${part}: every call the card names is in the part's code`, !invented.length, `not in ${part}.js: ${invented.join(', ')}`);
}
console.log(`\ncheck-cards: ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
