'use strict';
/* The React dashboard itself, mounted in happy-dom (tests/_react-env.cjs)
   over a small generic vault with no Rhythm or Budget: what the move to React
   and Chakra must keep true.
   - mounting puts .vs-root on the view and draws .vs-app; emotion's rules
     sit under .vs-root and there is no global body rule;
   - typing in search keeps the input node, ranks, and the keys move the
     selection; Escape clears;
   - edit mode draws the hidden strip and each card's grip, and Done takes
     them away;
   - the plain look follows Obsidian's light/dark through css-change;
   - a narrow pane (not window) gives the one-column layout;
   - stop() unmounts, and the last dashboard to close takes its styles away. */
const assert = require('node:assert');
const obsidian = require('./_stub.cjs');
const { win, sleep, flush, type } = require('./_react-env.cjs');
const DB = require('../src/dashboard');
const { DEFAULT_SETTINGS } = require('../src/constants');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };

const PATHS = ['Home.md', 'Notes/Hobbies.md', 'Notes/Home base.md', 'Projects/Work Hub.md', 'Reference/guide.pdf'];
function mount(o) {
  o = o || {};
  const files = PATHS.map((p, i) => ({ path: p, name: p.slice(p.lastIndexOf('/') + 1), basename: p.slice(p.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), extension: p.slice(p.lastIndexOf('.') + 1), stat: { ctime: 1, mtime: 1000 + i, size: 100 } }));
  const byPath = new Map(files.map(f => [f.path, f]));
  const events = {};
  const app = {
    vault: { getFiles: () => files.slice(), getName: () => 'My Vault', on: () => ({}), getFileByPath: p => byPath.get(p) || null, getFolderByPath: () => null, cachedRead: async () => '# x\n', read: async () => '' },
    metadataCache: { getFileCache: () => null, resolvedLinks: {}, unresolvedLinks: {}, on: () => ({}) },
    workspace: { getLastOpenFiles: () => ['Home.md'], on: (name, fn) => { events[name] = fn; return {}; }, getLeaf: () => ({ openFile: async () => {} }) },
    commands: { executeCommandById: () => true }, plugins: { plugins: {}, manifests: {} },
  };
  const settings = Object.assign({}, DEFAULT_SETTINGS, { showWeather: false, effect: 'none', intensity: 0, background: 'gradient' }, o.settings || {});
  const root = document.body.appendChild(document.createElement('div'));
  root.className = 'view-content';
  const plugin = { app, settings, loadWeatherCache: () => ({}), saveWeatherCache() {}, clearWeatherCache() {}, async saveSettings() {} };
  plugin.refreshViews = () => ctl.refresh();
  const view = { plugin, contentEl: root, registerEvent() {}, registerInterval() {} };
  const ctl = DB.mountDashboard(view);
  return { ctl, root, events, plugin };
}
const styles = () => Array.from(document.querySelectorAll('style[data-emotion]')).map(s => s.textContent + Array.from((s.sheet && s.sheet.cssRules) || []).map(r => r.cssText).join('')).join('\n');

/* happy-dom lays nothing out: the pane's width and its ResizeObserver are faked. */
let paneWidth = 1200;
const observers = [];
const roFire = () => observers.forEach(cb => cb([]));
globalThis.ResizeObserver = class { constructor(cb) { observers.push(cb); } observe() {} disconnect() {} };
Object.defineProperty(win.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.classList && this.classList.contains('vs-root') ? paneWidth : 0; } });

(async () => {
  document.body.className = 'theme-dark';
  const m = mount();
  await m.ctl.start();
  await flush();
  const q = s => m.root.querySelector(s);

  /* ---- mounted and scoped ------------------------------------------------- */
  ok(m.root.classList.contains('vs-root'), 'the view carries .vs-root');
  ok(q('.vs-app') && q('.vs-page') && q('.vs-search-input'), 'the dashboard is drawn');
  ok(/Good (morning|afternoon|evening|night)/.test(q('.vs-greet').textContent), 'the greeting');
  eq(q('.vs-vault').textContent, 'My Vault');
  ok(q('.vs-recent') && q('.vs-stats'), 'Recent and Vault cards on the page');
  ok(!q('.vs-nudge') && !q('.vs-rhythm'), 'no Rhythm: no Rhythm cards');
  const css = styles();
  ok(/\.vs-root \.vsx-/.test(css), 'emotion rules sit under .vs-root');
  ok(!/(^|})\s*body\s*\{/.test(css), 'no global body rule');
  ok(!/@layer/.test(css), 'no cascade layers');

  /* ---- search --------------------------------------------------------------- */
  const input = q('.vs-search-input');
  input.focus();
  type(input, 'ho');
  await sleep(80); await flush();
  ok(q('.vs-search-input') === input, 'typing keeps the field\'s node');
  eq(input.value, 'ho');
  ok(q('.vs-search-wrap').classList.contains('has-query') && q('.vs-search-clear'), 'the clear button shows with a query');
  const names = Array.from(m.root.querySelectorAll('.vs-result-name')).map(n => n.textContent);
  ok(names.some(n => /Home/.test(n)), 'ranked file names: ' + names.join(', '));
  ok(/Search everything for “ho”/.test(q('.vs-result-all').textContent), 'the search-everything row');
  const sel = () => Array.from(m.root.querySelectorAll('.vs-result')).findIndex(n => n.classList.contains('is-sel'));
  eq(sel(), 0, 'the first row is selected');
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  await flush();
  eq(sel(), 1, 'ArrowDown moves the selection');
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await flush();
  ok(!q('.vs-results') && input.value === '', 'Escape clears the query and the results');

  /* ---- edit mode -------------------------------------------------------------- */
  q('[title^="Edit the page"]').click();
  await flush();
  ok(q('.vs-app').classList.contains('is-editing'), 'edit mode on the screen');
  ok(q('.vs-hidden-strip') && /Nothing hidden/.test(q('.vs-hidden-strip').textContent), 'the hidden strip');
  eq(m.root.querySelectorAll('.vs-grip').length, m.root.querySelectorAll('.vs-card').length, 'every card has a grip');
  ok(m.root.querySelectorAll('.vs-tile-x').length > 0, 'tiles can be removed');
  q('[title="Done editing"]').click();
  await flush();
  ok(!q('.vs-hidden-strip') && !q('.vs-grip') && !q('.vs-tile-x'), 'Done takes the edit controls away');

  /* ---- light and dark follow Obsidian ------------------------------------------- */
  m.plugin.settings.background = 'none';
  m.ctl.refresh(); await flush();
  ok(q('.vs-app').classList.contains('is-plain') && q('.vs-app').classList.contains('dark'), 'plain look, dark');
  document.body.className = 'theme-light';
  if (m.events['css-change']) m.events['css-change']();
  await flush();
  ok(q('.vs-app').classList.contains('light'), 'css-change: now light');

  /* ---- the pane decides the layout ----------------------------------------------- */
  const hint = () => { q('.vs-sub').click(); return flush().then(() => { const h = !!q('.vs-cal-hint'); q('.vs-sub').click(); return flush().then(() => h); }); };
  ok(!m.ctl.state.narrow && await hint(), 'wide: the calendar carries its hint');
  paneWidth = 520; roFire(); await flush();
  ok(m.ctl.state.narrow && m.ctl.state.mid, 'a 520px pane is narrow');
  ok(!(await hint()), 'narrow: the hint gives way');
  paneWidth = 900; roFire(); await flush();
  ok(!m.ctl.state.narrow && m.ctl.state.mid, 'a 900px pane is the two-column middle');

  /* ---- stop ------------------------------------------------------------------- */
  m.ctl.stop();
  await flush();
  ok(!m.root.classList.contains('vs-root') && !m.root.firstChild, 'stop() unmounts and leaves the view clean');
  ok(!/\.vs-root \.vsx-/.test(styles()), 'the last dashboard to close takes its styles away');
  eq(obsidian.notices.length, 0, 'nothing went wrong on the way');

  console.log(`view OK (${checks} checks)`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
