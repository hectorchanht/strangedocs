// Seam: what the README, the pages and the CI config say about this site must stay true.
// First drift sweep, 2026-12-29. Facts about records (index, sitemap, feed) are in site-integrity.test.mjs.
// Run: node scripts/docs-truth.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const markup = (f) => read(f).replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const pages = tracked.filter((f) => f.endsWith('.html'));
const publicPages = pages.filter((f) => f !== '404.html');
const address = (f) => 'https://strangedocs.com/' + f.replace(/index\.html$/, '');

test('both READMEs link only to files that exist and name the licence in LICENSE', () => {
  const licence = read('LICENSE').match(/PolyForm Noncommercial License 1\.0\.0/)[0];
  for (const f of ['README.md', 'README.en.md']) {
    const links = [...read(f).matchAll(/\]\(([^)#]+)[^)]*\)/g)].map((m) => m[1]).filter((l) => !/^\w+:/.test(l));
    assert.ok(links.length >= 3, f);
    assert.deepEqual(links.filter((l) => !fs.existsSync(path.join(root, l))), [], f);
    assert.ok(read(f).includes(licence), f);
  }
});

test('every test file is run by a workflow', () => {
  const ci = tracked.filter((f) => f.startsWith('.github/workflows/')).map(read).join('\n').replace(/^\s*#.*$/gm, '');
  const tests = tracked.filter((f) => /\.test\.mjs$|(^|\/)test_\w+\.py$/.test(f));
  assert.ok(tests.length > 5);
  assert.deepEqual(tests.filter((f) => !ci.includes(f)), []);
});

test('the home page totals and topic counts match the search index', () => {
  const index = JSON.parse(read('search/index.html').match(/const IDX=(\[[\s\S]*?\]);\n/)[1]);
  const home = markup('index.html');
  const stat = (label) => Number(home.match(new RegExp(`<b>(\\d+)</b><span>${label}</span>`))[1]);
  assert.equal(stat('FILES'), index.length);
  assert.equal(stat('DOCUMENTS'), index.filter((r) => r.status === 'verified').length);
  assert.equal(stat('TOPICS'), new Set(index.map((r) => r.tid)).size);
  for (const f of ['index.html', 'topics/index.html']) {
    const cards = [...markup(f).matchAll(/class="card" href="\/topics\/([\w-]+)\/"[\s\S]*?(\d+) FILES/g)];
    assert.equal(cards.length, stat('TOPICS'), f);
    for (const [, id, n] of cards) assert.equal(Number(n), index.filter((r) => r.tid === id).length, `${f}: ${id}`);
  }
});

// Known gaps from the 2026-12-29 sweep. `todo` reports them without failing the run;
// remove the flag with the fix so they cannot come back.
test('a page still pending review is not also labelled as a confirmed DOCUMENT', { todo: '3 watcher pages carry both labels' }, () => {
  const both = pages.filter((f) => f.startsWith('doc/') && /st-pending/.test(markup(f)) && /st-verified/.test(markup(f)));
  assert.deepEqual(both, []);
});

test('the About page explains the AI review that doc pages link to it for', { todo: 'About never mentions the AI review' }, () => {
  assert.ok(pages.some((f) => f.startsWith('doc/') && markup(f).includes('How we review')));
  assert.match(markup('about/index.html').match(/<main[\s\S]*?<\/main>/)[0], /\bAI\b/);
});

test('every public page names its own canonical address', { todo: 'only the home page has one' }, () => {
  assert.deepEqual(publicPages.filter((f) => !read(f).includes(`<link rel="canonical" href="${address(f)}">`)), []);
});

test('every public page has its own description and a social card', { todo: 'one description is shared; only the home page has a card' }, () => {
  const seen = new Set();
  for (const f of publicPages) {
    const d = read(f).match(/<meta name="description" content="([^"]+)"/)?.[1];
    assert.ok(d && !seen.has(d), `${f}: description missing or shared`);
    seen.add(d);
    assert.match(read(f), /property="og:title"/, f);
  }
});

test('every page has one h1', { todo: 'search and topics start at h2' }, () => {
  assert.deepEqual(pages.filter((f) => (markup(f).match(/<h1\b/g) ?? []).length !== 1), []);
});

test('the pre-push gate ignores folders git ignores', { todo: 'check.py walks the working folder, not what is pushed' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-truth-'));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', dir]);
  fs.writeFileSync(path.join(dir, '.gitignore'), read('.gitignore'));
  fs.mkdirSync(path.join(dir, '.planning'));
  fs.writeFileSync(path.join(dir, '.planning/x.txt'), '');
  const r = spawnSync('python3', ['-B', path.join(root, '.github/dawn-gate/check.py'), dir], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
});
