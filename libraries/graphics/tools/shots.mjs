import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = process.argv[2]; const page0 = process.argv[3]; const out = process.argv[4]; const queries = process.argv.slice(5);
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(0);
const port = srv.address().port;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const qs of queries) { const p = await b.newPage({ viewport: { width: 960, height: 540 } }); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(`http://127.0.0.1:${port}/${page0}?${qs}`); await p.waitForFunction(() => window.__frames > 3, null, { timeout: 60000 }).catch(() => errs.push('no frames'));
  const name = `${out}_${qs.replace(/[^a-z0-9]+/gi, '_')}.png`; await p.screenshot({ path: name }); console.log(name, errs.length ? 'ERRORS: ' + errs.join(' | ').slice(0, 400) : 'ok'); await p.close(); }
await b.close(); srv.close();
