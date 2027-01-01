// Seam: the same record is written by hand into its page, the search index, its topic page, sitemap.xml,
// llms.txt and feed.xml. Nothing generates them here, so one missed copy hides a file silently.
// The same goes for the scripts pasted into every page (analytics, language) and the files browsers and crawlers read.
// Run: node scripts/site-integrity.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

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

test('the web manifest, icons and social image exist at the size they claim', () => {
  const size = (url) => {
    const png = fs.readFileSync(path.join(root, new URL(url, 'https://strangedocs.com').pathname));
    assert.equal(png.toString('latin1', 1, 4), 'PNG', url);
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  };
  const manifest = JSON.parse(read('site.webmanifest'));
  assert.ok(served(manifest.start_url));
  for (const icon of manifest.icons) assert.equal(size(icon.src), icon.sizes, icon.src);
  for (const [want, purpose] of [['192x192', undefined], ['512x512', undefined], ['512x512', 'maskable']]) {
    assert.ok(manifest.icons.some((i) => i.sizes === want && i.purpose === purpose), `no ${want} ${purpose ?? 'any'} icon`);
  }
  const og = (name) => read('index.html').match(new RegExp(`property="og:${name}" content="([^"]+)"`))[1];
  assert.equal(size(og('image')), `${og('image:width')}x${og('image:height')}`);
});

test('robots.txt lets crawlers in and names the sitemap', () => {
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.doesNotMatch(robots, /^Disallow: *\S/m);
  assert.equal(robots.match(/^Sitemap: (.*)$/m)[1], 'https://strangedocs.com/sitemap.xml');
});

test('every page loads the shared language script before its body, for the language it is written in', () => {
  for (const f of pages) {
    const html = read(f);
    const tag = html.slice(0, html.indexOf('</head>')).match(/<script src="https:\/\/dawnstudio\.app\/lib\/dawn-lang\/v1\/dawn-lang\.js" data-langs="([\w-]+)"><\/script>/);
    assert.ok(tag, `${f}: language script missing, late, or deferred`);
    assert.equal(tag[1], html.match(/<html lang="([^"]+)"/)[1], f);
  }
});

const analytics = (f) => [...read(f).matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((s) => s.includes('window.DA ='));

/** Runs the shipped analytics block on a stub page; `sent` holds every event that left the browser. */
function visit({ stored = {}, doNotTrack } = {}) {
  const store = new Map(Object.entries(stored));
  const sent = [];
  const on = {};
  const listen = (type, fn) => { (on[type] ??= []).push(fn); };
  const location = new URL('https://strangedocs.com/doc/28-pages/?q=private');
  const window = { location, innerWidth: 320, addEventListener: listen,
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } };
  const fetch = async (url, { body }) => { sent.push(...JSON.parse(body).batch.map((e) => ({ url, ...e }))); };
  vm.runInNewContext(analytics('index.html')[0], { window, location, fetch, URL, setInterval() {}, clearInterval() {},
    navigator: { doNotTrack }, document: { documentElement: { lang: 'en' }, addEventListener: listen },
    get DA() { return window.DA; } });
  return { sent, store, fire: (type, event) => (on[type] ?? []).forEach((fn) => fn(event)) };
}
const clickOn = (href) => ({ target: { closest: () => ({ href }) } });

test('every page carries the same single analytics block', () => {
  const [block] = analytics('index.html');
  assert.ok(block);
  for (const f of pages) assert.ok(analytics(f).length === 1 && analytics(f)[0] === block, f);
});

test('a visit reports its page view, outbound click and script error, with no IP and no query', () => {
  const { sent, fire } = visit();
  fire('click', clickOn('https://vault.fbi.gov/x?token=private'));
  fire('click', clickOn('https://strangedocs.com/about/'));
  fire('error', { message: 'x is not defined', filename: 'https://strangedocs.com/theme/theme.js?q=private', lineno: 3, colno: 1 });
  fire('pagehide');
  assert.deepEqual(sent.map((e) => e.event), ['session_start', 'pageview', 'outbound', 'error', 'session_end']);
  assert.equal(sent[1].properties.page, '/doc/28-pages/');
  assert.equal(sent[2].properties.dest, 'vault.fbi.gov');
  assert.equal(sent[3].properties.source, '/theme/theme.js');
  for (const { properties: p } of sent) {
    assert.deepEqual([p.game, p.product_type, p.$ip, p.$geoip_disable, p.$process_person_profile], ['strangedocs', 'site', '0.0.0.0', true, false]);
  }
  assert.doesNotMatch(JSON.stringify(sent), /private/);
});

test('Do Not Track and a saved opt-out send nothing and store no visitor ID', () => {
  for (const reader of [{ doNotTrack: '1' }, { stored: { 'dawn-analytics-off': '1' } }]) {
    const { sent, store, fire } = visit(reader);
    fire('click', clickOn('https://vault.fbi.gov/'));
    fire('pagehide');
    assert.deepEqual(sent, []);
    assert.equal(store.has('dawn-anon-id'), false);
  }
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
