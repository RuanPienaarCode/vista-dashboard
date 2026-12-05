'use strict';
/* The recount after a vault change reads and scans only the notes whose
   mtime moved (the rest come from a per-note cache), and still sees the
   edit: words, open tasks and the Tasks card all follow the changed note.
   A deleted note leaves the totals. Gym notes are always re-read: the Gym
   card needs their text. */
const assert = require('node:assert');
require('./_stub.cjs');
const { flush } = require('./_react-env.cjs');
const DB = require('../src/dashboard');
const D = require('../src/dates');
const { DEFAULT_SETTINGS } = require('../src/constants');

const today = D.todayISO();
const notes = new Map([
  ['a.md', { text: 'one two three', mtime: 1 }],
  ['b.md', { text: `- [ ] pay ${'\u{1F4C5}'} ${today}`, mtime: 1 }],
  ['Gym/Plans/Main.md', { text: '---\nactive: true\n---\n## Push (any)\n- bench\n', mtime: 1 }],
]);
const reads = [];
const fileOf = p => ({ path: p, basename: p.slice(p.lastIndexOf('/') + 1, -3), extension: 'md', stat: { ctime: 1, mtime: notes.get(p).mtime, size: 1 } });
const app = {
  vault: {
    getFiles: () => [...notes.keys()].map(fileOf), getName: () => 'V', on: () => ({}),
    getFileByPath: p => (notes.has(p) ? fileOf(p) : null), getFolderByPath: p => (p === 'Gym/Plans' ? {} : null),
    cachedRead: async f => { reads.push(f.path); return notes.get(f.path).text; },
  },
  metadataCache: { getFileCache: () => null, resolvedLinks: {}, unresolvedLinks: {}, on: () => ({}) },
  workspace: { getLastOpenFiles: () => [], on: () => ({}), getLeaf: () => ({ openFile: async () => {} }) },
  commands: { executeCommandById: () => true }, plugins: { plugins: {}, manifests: {} },
};
const settings = Object.assign({}, DEFAULT_SETTINGS, { showWeather: false, effect: 'none', background: 'gradient' });
const root = document.body.appendChild(document.createElement('div'));
const plugin = { app, settings, loadWeatherCache: () => ({}), saveWeatherCache() {}, clearWeatherCache() {}, async saveSettings() {} };
const ctl = DB.mountDashboard({ plugin, contentEl: root, registerEvent() {}, registerInterval() {} });

(async () => {
  await ctl.start();
  await ctl.ui.gatherStats(true);
  await flush();
  const st = ctl.state;
  assert.strictEqual(st.stats.words, 3 + 4 + 3, 'words from every note');
  assert.strictEqual(st.stats.tasksOpen, 1);
  assert.strictEqual(st.tasks.due.length, 1, 'the Tasks card sees b.md');
  assert.ok(st.gym && st.gym.available, 'the Gym card read its plan');

  reads.length = 0;
  notes.set('a.md', { text: 'one two three four five', mtime: 2 });
  notes.set('b.md', { text: `- [x] pay ${'\u{1F4C5}'} ${today}`, mtime: 2 });
  await ctl.ui.gatherStats(true);
  assert.deepStrictEqual(reads.sort(), ['Gym/Plans/Main.md', 'a.md', 'b.md'], 'only changed notes (and the gym note) are read');
  assert.strictEqual(st.stats.words, 5 + 5 + 3, 'the edit is counted');
  assert.strictEqual(st.stats.tasksOpen, 0, 'the ticked task is no longer open');
  assert.strictEqual(st.tasks.due.length, 0, 'and has left the Tasks card');

  reads.length = 0;
  await ctl.ui.gatherStats(true);
  assert.deepStrictEqual(reads, ['Gym/Plans/Main.md'], 'nothing changed: only the gym note is read');

  notes.delete('a.md');
  await ctl.ui.gatherStats(true);
  assert.strictEqual(st.stats.words, 5 + 3, 'a deleted note leaves the totals');
  assert.ok(!plugin._noteCache.has('a.md'), 'and the cache');

  ctl.stop();
  console.log('stats-recount OK');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
