// Seam: every served HTML page is listed in dawn-chrome.json, so `check` covers it.
// A page added without a listing would ship hand-rolled (or no) chrome silently.
// Run: node scripts/dawn-chrome-pages.test.mjs  (exit 0 = every page listed)
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'dawn-chrome.json'), 'utf8'));
const listed = new Set(cfg.pages.map((p) => (typeof p === 'string' ? p : p.path)));
const found = [];
(function walk(d) {
  for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'scripts' || e.name === 'node_modules') continue;
    const rel = path.join(d, e.name);
    if (e.isDirectory()) walk(rel); else if (e.name.endsWith('.html')) found.push(rel);
  }
})('');
const missing = found.filter((f) => !listed.has(f));
const stale = [...listed].filter((f) => !found.includes(f));
if (missing.length || stale.length) {
  for (const f of missing) console.error(`dawn-chrome pages: ${f} is served but not listed in dawn-chrome.json`);
  for (const f of stale) console.error(`dawn-chrome pages: ${f} is listed but does not exist`);
  process.exit(1);
}
if (found.length === 0) { console.error('dawn-chrome pages: no HTML found'); process.exit(1); }
console.log(`dawn-chrome pages: OK (${found.length} pages listed)`);
