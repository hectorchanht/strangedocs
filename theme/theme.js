// Wires the header switch to @dawn-studio/theme (dawn-theme.js = version 0.2.0 from npm, byte for byte).
// The head script of every page is themeInitScript(options): it sets the theme before the first paint.
import { applyTheme, nextTheme, readTheme } from './dawn-theme.js';
import { options } from './options.js';

const button = document.querySelector('.theme-switch');
const show = () => button.setAttribute('aria-pressed', String(readTheme(options) === 'light'));
button.addEventListener('click', () => {
  applyTheme(nextTheme(readTheme(options), options), options);
  show();
});
show();
