'use strict';
/* The shuffle button's photo survives a refresh. refreshViews() runs after
   every saved change (a card resized, a tile saved, a setting, a sync from
   another device); it used to pick the day's photo again, so a shuffle
   undid itself the next time anything was touched. Changing the photo
   settings still picks afresh. */
const assert = require('node:assert');
require('./_stub.cjs');
const { flush } = require('./_react-env.cjs');
const DB = require('../src/dashboard');
const { DEFAULT_SETTINGS } = require('../src/constants');

const PATHS = ['Bg/a.jpg', 'Bg/b.jpg', 'Bg/c.jpg', 'Other/d.jpg', 'Home.md'];
const files = PATHS.map(p => ({ path: p, basename: p.slice(p.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), extension: p.slice(p.lastIndexOf('.') + 1), stat: { ctime: 1, mtime: 1, size: 1 } }));
const byPath = new Map(files.map(f => [f.path, f]));
const app = {
  vault: { getFiles: () => files.slice(), getName: () => 'V', on: () => ({}), getFileByPath: p => byPath.get(p) || null, getFolderByPath: () => null, cachedRead: async () => '', getResourcePath: f => 'app://' + f.path },
  metadataCache: { getFileCache: () => null, resolvedLinks: {}, unresolvedLinks: {}, on: () => ({}) },
  workspace: { getLastOpenFiles: () => [], on: () => ({}), getLeaf: () => ({ openFile: async () => {} }) },
  commands: { executeCommandById: () => true }, plugins: { plugins: {}, manifests: {} },
};
const settings = Object.assign({}, DEFAULT_SETTINGS, { showWeather: false, effect: 'none', background: 'photos', photoFolder: 'Bg', photoMode: 'daily' });
const root = document.body.appendChild(document.createElement('div'));
const plugin = { app, settings, loadWeatherCache: () => ({}), saveWeatherCache() {}, clearWeatherCache() {}, async saveSettings() {} };
const view = { plugin, contentEl: root, registerEvent() {}, registerInterval() {} };
const ctl = DB.mountDashboard(view);

(async () => {
  await ctl.start();
  await flush();
  const daily = ctl.state.photo;
  assert.ok(daily && daily.startsWith('Bg/'), 'a photo from the folder');

  ctl.nextPhoto();
  const shuffled = ctl.state.photo;
  assert.notStrictEqual(shuffled, daily, 'shuffle moves on');

  ctl.refresh();
  assert.strictEqual(ctl.state.photo, shuffled, 'a refresh keeps the shuffled photo');
  ctl.refresh();
  assert.strictEqual(ctl.state.photo, shuffled, 'and keeps it again');

  settings.photoFolder = 'Other';
  ctl.refresh();
  assert.strictEqual(ctl.state.photo, 'Other/d.jpg', 'a new folder picks afresh');

  settings.photoFolder = 'Bg';
  ctl.refresh();
  assert.strictEqual(ctl.state.photo, daily, 'back to the old folder: the day\'s photo, not the old shuffle');

  ctl.stop();
  console.log('photo-shuffle OK');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
