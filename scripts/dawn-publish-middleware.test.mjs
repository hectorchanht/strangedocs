// Seam: functions/_middleware.js is the only thing between the public web and every repo-only file
// (Cloudflare Pages uploads the whole repo). It must pass published paths through and 404 the rest.
// Runs the real middleware with the real _routes.json and dawn-publish.json, offline.
// Run: node scripts/dawn-publish-middleware.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dawn-publish-test-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// The Pages bundler imports JSON bare; Node needs the import attribute. Only those lines change.
const source = fs.readFileSync(path.join(root, 'functions/_middleware.js'), 'utf8');
const runnable = source.replace(/^(import \w+ from '\.\.\/([\w-]+\.json)');$/gm, (_, line, file) => {
  fs.copyFileSync(path.join(root, file), path.join(dir, file));
  return `${line} with { type: 'json' };`;
});
fs.mkdirSync(path.join(dir, 'functions'));
fs.writeFileSync(path.join(dir, 'functions/_middleware.mjs'), runnable);
const { isPublic, onRequest } = await import(pathToFileURL(path.join(dir, 'functions/_middleware.mjs')));

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const REPO_ONLY = /^(\.|functions\/|scripts\/|README|package\.json$|_routes\.json$|dawn-publish\.json$)/;

async function ask(pathname, method = 'GET') {
  const asked = [];
  const passed = new Response('published');
  const res = await onRequest({
    request: new Request('https://example.test' + pathname, { method }),
    env: { ASSETS: { fetch: async (url) => { asked.push(new URL(url).pathname); return new Response('not-found page'); } } },
    next: async () => passed,
  });
  return { res, asked, published: res === passed };
}

test('every tracked repo-only file answers 404', async () => {
  const files = tracked.filter((f) => REPO_ONLY.test(f));
  assert.ok(files.includes('functions/_middleware.js') && files.includes('README.md'));
  for (const f of files) {
    const { res, published } = await ask('/' + f);
    assert.equal(published, false, f);
    assert.equal(res.status, 404, f);
  }
});

test('every other tracked file is published, by file path and by page address', () => {
  for (const f of tracked.filter((x) => !REPO_ONLY.test(x))) {
    assert.ok(isPublic('/' + f), f);
    if (f.endsWith('index.html')) assert.ok(isPublic('/' + f.slice(0, -'index.html'.length)), f);
  }
});

test('internal and unknown paths are denied by default', () => {
  for (const p of ['/.env', '/.git/config', '/.planning/todos', '/plans/x.md', '/new-file.txt', '/scripts',
    '/scripts/', '/functions/_middleware', '/README', '/DOC/28-pages/', '/docs/', '/document', '/doc-old/x',
    '//doc/28-pages/', '/%64oc/28-pages/', '/robots.txt.bak']) {
    assert.equal(isPublic(p), false, p);
  }
});

test('dot segments cannot climb out of a published folder', async () => {
  for (const p of ['/doc/../README.md', '/doc/%2e%2e/README.md', '/topics/../.github/dawn-gate/check.py']) {
    assert.equal((await ask(p)).res.status, 404, p);
  }
});

test('spellings that Pages redirects to a published page pass through', () => {
  for (const p of ['/', '/index', '/index.html', '/404.html', '/doc', '/doc/28-pages', '/about', '/about.html', '/feed.xml/']) {
    assert.ok(isPublic(p), p);
  }
});

test('a query string neither publishes nor hides a path', async () => {
  assert.equal((await ask('/README.md?x=/doc/')).published, false);
  assert.equal((await ask('/search/?q=epstein')).published, true);
});

test('a denied path gets the site 404 page, uncached, and never its own file', async () => {
  const { res, asked } = await ask('/README.md');
  assert.deepEqual(asked, ['/404']);
  assert.equal(await res.text(), 'not-found page');
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('HEAD on a denied path is a 404 with no body', async () => {
  const { res } = await ask('/README.md', 'HEAD');
  assert.equal(res.status, 404);
  assert.equal(res.body, null);
});
