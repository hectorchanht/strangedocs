// Seam: the archive search is one inline script in search/index.html. A syntax slip or a renamed
// element id would leave an empty results box with no error anyone sees.
// Runs the shipped inline script against a minimal page stub.
// Run: node scripts/search.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../search/index.html', import.meta.url), 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('const IDX='));
assert.ok(script, 'search script not found in search/index.html');

function open(search = '') {
  const elements = {};
  for (const [, id] of html.replace(/<script>[\s\S]*?<\/script>/g, '').matchAll(/\sid="([^"]+)"/g)) {
    elements[id] = { value: '', innerHTML: '', on: {}, addEventListener(type, fn) { this.on[type] = fn; } };
  }
  vm.runInNewContext(script, { document: { getElementById: (id) => elements[id] ?? null }, location: { search }, URLSearchParams });
  return {
    box: elements.q,
    results: () => elements.results.innerHTML,
    hits: () => [...elements.results.innerHTML.matchAll(/href="\/doc\/([^"/]+)\/"/g)].map((m) => m[1]),
    type(value) { elements.q.value = value; elements.q.on.input({ target: elements.q }); },
  };
}

test('typing finds a file by title, whatever the case or outer spaces', () => {
  const page = open();
  page.type('  WATERGATE ');
  assert.ok(page.hits().includes('watergate-tapes'));
  assert.ok(!page.hits().includes('bohemian-grove'));
});

test('search also covers topic, tags and summary', () => {
  const page = open();
  page.type('9/11: the documents');
  assert.ok(page.hits().includes('28-pages'), 'topic');
  page.type('watergate nixon');
  assert.ok(page.hits().includes('watergate-tapes'), 'tags');
  page.type('joint inquiry');
  assert.ok(page.hits().includes('28-pages'), 'summary');
});

test('a query under 2 characters asks for more and clears old results', () => {
  const page = open();
  page.type('watergate');
  page.type(' w ');
  assert.deepEqual(page.hits(), []);
  assert.match(page.results(), /at least 2 characters/);
});

test('no match says so', () => {
  const page = open();
  page.type('zzqqxx');
  assert.match(page.results(), /No files match/);
});

test('a broad query is capped at 40 results', () => {
  const page = open();
  page.type('the');
  assert.equal(page.hits().length, 40);
});

test('?q= fills the box and searches on load; no q leaves results empty', () => {
  const page = open('?q=watergate');
  assert.equal(page.box.value, 'watergate');
  assert.ok(page.hits().includes('watergate-tapes'));
  assert.equal(open().results(), '');
});

test('the query is never written into the page as HTML', () => {
  const page = open('?q=' + encodeURIComponent('<img src=x onerror=alert(1)>'));
  assert.doesNotMatch(page.results(), /<img|onerror/);
});
