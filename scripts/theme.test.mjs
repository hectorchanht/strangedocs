// Seam: every page is hand-written with its own copy of the tokens, the head script and the header switch.
// All of them must open dark, keep a saved choice, and be readable in both themes (T43, WCAG 1.4.3).
// Run: node scripts/theme.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { themeInitScript } from '../theme/dawn-theme.js';
import { options } from '../theme/options.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const pages = execFileSync('git', ['ls-files', '-z', '*.html'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const style = (f) => read(f).match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
const tokens = (css, selector) => Object.fromEntries([...(css.split(`${selector}{`)[1] ?? '').split('}')[0].matchAll(/--([\w-]+):([^;]+);/g)].map((m) => [m[1], m[2]]));

const css = style('index.html');
const dark = tokens(css, ':root');
const themes = { dark, light: { ...dark, ...tokens(css, '\n[data-theme="light"]') } };

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const over = (top, alpha, under) => top.map((v, i) => v * alpha + under[i] * (1 - alpha));
const luminance = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('every page carries the same tokens, head script and switch', () => {
  assert.ok(pages.length > 70);
  for (const f of pages) {
    const html = read(f);
    assert.equal(style(f), css, f);
    const script = html.indexOf(`<script>${themeInitScript(options)}</script>`);
    assert.ok(script > html.indexOf('<meta name="theme-color"') && script < html.indexOf('<style>'), `${f}: head script missing or late`);
    assert.ok(html.includes('<script type="module" src="/theme/theme.js"></script>'), f);
    assert.equal(html.match(/<button[^>]*class="theme-switch"/g)?.length, 1, f);
  }
});

test('the light theme defines every colour of its own', () => {
  const light = tokens(css, '\n[data-theme="light"]');
  assert.deepEqual(Object.keys(dark).filter((k) => !['sans', 'mono'].includes(k) && !light[k]), []);
  assert.ok([light.bg, light.panel, light.panel2].every((c) => !/^#f{3,6}$/i.test(c)), 'light surfaces are cream, never white');
  for (const t of options.themes) assert.equal(options.colors[t], themes[t].bg, `${t}: browser bar`);
});

test('text is at least 4.5:1 in both themes', () => {
  for (const [name, t] of Object.entries(themes)) {
    for (const surface of ['bg', 'panel']) {
      const under = rgb(t[surface]);
      for (const text of ['ink', 'dim', 'faint', 'violet', 'violet-hover', 'cyan', 'green', 'red', 'yellow']) {
        const c = contrast(rgb(t[text]), under);
        assert.ok(c >= 4.5, `${name}: ${text} on ${surface} is ${c.toFixed(2)}`);
      }
      for (const [cls, text] of [['verified', 'green'], ['disputed', 'red'], ['unproven', 'yellow'], ['pending', 'dim']]) {
        const [, r, g, b, a] = css.match(new RegExp(`\\.st-${cls}\\{[^}]*background:rgba\\((\\d+),(\\d+),(\\d+),([\\d.]+)\\)`)).map(Number);
        const c = contrast(rgb(t[text]), over([r, g, b], a, under));
        assert.ok(c >= 4.5, `${name}: ${cls} badge on ${surface} is ${c.toFixed(2)}`);
      }
      const legal = contrast(over(rgb(t.ink), 0.6, under), under); // .dawn-footer__legal has opacity .6
      assert.ok(legal >= 4.5, `${name}: footer legal on ${surface} is ${legal.toFixed(2)}`);
    }
  }
});

test('first open is dark, a saved choice wins, blocked storage stays readable', () => {
  const open = (getItem) => {
    const html = { style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const meta = { setAttribute(_, v) { this.content = v; } };
    const window = { matchMedia: (q) => ({ matches: /light/.test(q) }) }; // the device prefers light
    vm.runInNewContext(themeInitScript(options), { localStorage: { getItem }, window, document: { documentElement: html, querySelector: () => meta } });
    return [html.attrs['data-theme'], html.style.colorScheme, meta.content];
  };
  assert.deepEqual(open(() => null), ['dark', 'dark', '#08080f']);
  assert.deepEqual(open(() => 'light'), ['light', 'light', '#f5f0e6']);
  assert.deepEqual(open(() => 'neon'), ['dark', 'dark', '#08080f']);
  assert.deepEqual(open(() => { throw new Error('blocked'); }), [undefined, undefined, undefined]); // :root is the dark set
});

test('the vendored library is the published 0.2.0, byte for byte', () => {
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root, 'theme/dawn-theme.js'))).digest('hex'), '642961ac92fd6431155483986ea171e4dad9301889583b1884821da672e7026a');
});

test('the header switch flips the theme, saves it for the next page, and works with storage blocked', async () => {
  const visit = async (name, storage) => {
    const html = { attrs: { 'data-theme': 'dark' }, style: {}, getAttribute(k) { return this.attrs[k] ?? null; }, setAttribute(k, v) { this.attrs[k] = v; } };
    const meta = { setAttribute(_, v) { this.content = v; } };
    const button = { setAttribute(k, v) { this[k] = v; }, addEventListener(type, fn) { this[type] = fn; } };
    const page = { '.theme-switch': button, 'meta[name="theme-color"]': meta };
    globalThis.window = { localStorage: storage };
    globalThis.document = { documentElement: html, querySelector: (q) => page[q] ?? null };
    await import(`../theme/theme.js?${name}`); // the shipped module; the query gives each visit a fresh run
    const seen = () => [html.attrs['data-theme'], button['aria-pressed'], meta.content];
    const states = [seen().slice(0, 2)];
    for (let i = 0; i < 2; i++) { button.click(); states.push(seen()); }
    return states;
  };
  const expected = [['dark', 'false'], ['light', 'true', '#f5f0e6'], ['dark', 'false', '#08080f']];
  const saved = [];
  try {
    assert.deepEqual(await visit('saves', { setItem: (k, v) => saved.push([k, v]) }), expected);
    assert.deepEqual(await visit('blocked', { setItem() { throw new Error('blocked'); } }), expected);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
  assert.deepEqual(saved.map(([, v]) => v), ['light', 'dark']);
  for (const [key] of saved) assert.ok(themeInitScript(options).includes(`getItem(${JSON.stringify(key)})`), 'the head script reads another key');
});
