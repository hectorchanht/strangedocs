// Seam: the same record is written by hand into its page, the search index, its topic page, sitemap.xml,
// llms.txt and feed.xml. Nothing generates them here, so one missed copy hides a file silently.
// Run: node scripts/site-integrity.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const folders = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, e) => ENTITIES[e]);
const markup = (s) => s.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
const siteUrls = (s) => [...s.matchAll(/https:\/\/strangedocs\.com(\/[^\s<>)"]*)/g)].map((m) => m[1]);
const served = (url) => {
  const p = url.replace(/[?#].*$/, '');
  return fs.existsSync(path.join(root, p.endsWith('/') ? p + 'index.html' : p));
};

const docs = folders('doc');
const topics = folders('topics');
const pages = ['index.html', '404.html', 'about/index.html', 'search/index.html', 'topics/index.html',
  ...topics.map((t) => `topics/${t}/index.html`), ...docs.map((d) => `doc/${d}/index.html`)];
const index = JSON.parse(read('search/index.html').match(/const IDX=(\[[\s\S]*?\]);\n/)[1]);

/** First nesting error in an XML text, or null. Enough for these flat files; not a full parser. */
function nestingError(xml) {
  const open = [];
  for (const [, close, name, self] of xml.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
    if (self) continue;
    if (!close) open.push(name);
    else if (open.at(-1) !== name) return `</${name}> closes <${open.at(-1)}>`;
    else open.pop();
  }
  return open.length ? `<${open.at(-1)}> is never closed` : null;
}

test('every internal link and image points at a file in the site', () => {
  const broken = [];
  for (const f of pages) {
    for (const [, url] of markup(read(f)).matchAll(/(?:href|src)="(\/(?!\/)[^"]*)"/g)) {
      if (!served(url)) broken.push(`${f} -> ${url}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('the search index lists every doc page exactly once', () => {
  assert.deepEqual(index.map((r) => r.id).sort(), docs);
});

test('each index record matches its page: title, date, status, a cited source', () => {
  for (const r of index) {
    const page = markup(read(`doc/${r.id}/index.html`));
    assert.equal(decode(page.match(/<title>(.*?)<\/title>/)[1]), `${r.title} · Strange Docs`, r.id);
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/, r.id);
    assert.ok(page.includes(r.date), `${r.id}: date ${r.date} not on page`);
    assert.ok(page.includes(`st-${r.status}`), `${r.id}: status ${r.status} not on page`);
    assert.match(page, /class="sources"[\s\S]*?href="https?:/, `${r.id}: no source link`);
  }
});

test('each topic page links exactly the docs filed under it', () => {
  assert.deepEqual([...new Set(index.map((r) => r.tid))].sort(), topics);
  for (const t of topics) {
    const linked = [...new Set([...read(`topics/${t}/index.html`).matchAll(/href="\/doc\/([^"/]+)\/"/g)].map((m) => m[1]))].sort();
    assert.deepEqual(linked, index.filter((r) => r.tid === t).map((r) => r.id).sort(), t);
  }
});

test('sitemap.xml and llms.txt list every doc and topic, and nothing that is gone', () => {
  assert.equal(nestingError(read('sitemap.xml')), null);
  for (const f of ['sitemap.xml', 'llms.txt']) {
    const urls = siteUrls(read(f));
    assert.deepEqual(urls.filter((u) => !served(u)), [], f);
    for (const u of [...docs.map((d) => `/doc/${d}/`), ...topics.map((t) => `/topics/${t}/`)]) assert.ok(urls.includes(u), `${f} lacks ${u}`);
  }
});

test('feed.xml links only to pages that exist', () => {
  const urls = siteUrls(read('feed.xml'));
  assert.ok(urls.length > 1);
  assert.deepEqual(urls.filter((u) => !served(u)), []);
});

// Known bugs, found by these tests on 2026-12-28. `todo` reports them without failing the run;
// remove the flag with the fix so they cannot come back.
test('feed.xml is well formed', { todo: 'an <item> open tag is missing, so XML parsers reject the feed' }, () => {
  assert.equal(nestingError(read('feed.xml')), null);
});

test('feed.xml dates are RFC 822, as RSS 2.0 requires', { todo: 'pubDate is ISO 8601' }, () => {
  for (const [, d] of read('feed.xml').matchAll(/<pubDate>(.*?)<\/pubDate>/g)) {
    assert.match(d, /^(\w{3}, )?\d{1,2} \w{3} \d{4} \d{2}:\d{2}(:\d{2})? ([+-]\d{4}|GMT|UT)$/);
  }
});
