// Seam: scripts/dawn-chrome.mjs downloads the shared component and runs it in CI. If the download fails
// or the component does nothing, the check must go red, never pass silently.
// Offline: a preload replaces fetch with a canned component.
// Run: node scripts/dawn-chrome-runner.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-runner-test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function run(component, { status = 200, args = ['check'] } = {}) {
  const stub = `globalThis.fetch = async () => new Response(${JSON.stringify(component)}, { status: ${status} });`;
  const r = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub), path.join(here, 'dawn-chrome.mjs'), ...args],
    { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp } });
  assert.deepEqual(fs.readdirSync(tmp), [], 'downloaded component left behind');
  return r;
}

test('passes when the component says OK, and gives it the command and repo root', () => {
  const r = run("console.log('dawn-chrome: OK', JSON.stringify(process.argv.slice(2)))", { args: [] });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(JSON.stringify(['check', path.resolve(here, '..')])), r.stdout);
});

test('fails when the download fails', () => {
  const r = run("console.log('dawn-chrome: OK')", { status: 503 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /cannot fetch .*HTTP 503/);
});

test('fails when the component exits 0 without saying OK', () => {
  const r = run('');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /did not run/);
});

test('passes on the exit code and output of a failing component', () => {
  const r = run("console.error('page drifted'); process.exit(3)");
  assert.equal(r.status, 3);
  assert.match(r.stderr, /page drifted/);
});

test('sync does not need the OK line', () => {
  assert.equal(run("console.log('synced')", { args: ['sync'] }).status, 0);
});
