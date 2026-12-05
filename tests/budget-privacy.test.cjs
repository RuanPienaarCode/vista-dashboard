'use strict';
/* The Budget card must show NO figure that the Budget plugin's privacy lock
   is hiding. 2026-10-07 audit, Vista budget lane. Synthetic data only.

   1. A rejected (or malformed) api.currentPeriod() is an error value with no
      figures.
   2. Installed-but-disabled, or enabled with no usable api, is a no-figures
      state; not installed at all is no card (null). Vista reads no budget
      file in any state.
   3. The dashboard can tell the api instance changed (budget-app reloads, so
      the lock it holds is a different object) and can tell whether a cached
      figure may still be shown.

     node tests/budget-privacy.test.cjs */
const assert = require('node:assert');
const B = require('../src/budget');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };

const FIGURE_FIELDS = ['budgeted', 'spent', 'available', 'left', 'overCats', 'periodLabel', 'asOfLabel', 'currency', 'daysLeft'];
const noFigures = (v, m) => { for (const k of FIGURE_FIELDS) ok(!(k in v), `${m}: no "${k}" field`); };

const FILES = { 'B/Settings.md': '---\ncurrency: "R"\n---\n' };
/* A vault that counts every touch, so "Vista read no budget file" is checked
   against the vault itself and not only against the value returned. */
function appWith(files, plugins, manifests) {
  const list = Object.keys(files).map(p => ({ path: p, basename: p.slice(p.lastIndexOf('/') + 1, -3), extension: 'md' }));
  const touched = { n: 0 };
  const app = {
    vault: {
      getFiles: () => { touched.n++; return list; },
      getFileByPath: p => { touched.n++; return files[p] !== undefined ? { path: p } : null; },
      cachedRead: f => { touched.n++; return files[f.path] || ''; },
    },
  };
  if (plugins || manifests) app.plugins = { plugins: plugins || {}, manifests: manifests || {} };
  app.touched = touched;
  return app;
}
const quiet = async fn => { const o = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = o; } };
const API = { apiVersion: 1, currentPeriod: async () => ({ start: '2026-09-01', end: '2999-01-01', asOf: '2026-09-13', label: 'x', budgeted: 1, spent: 1, left: 0, currency: { symbol: 'R' } }), onChange: () => () => {} };

(async () => {
  /* ---- 1. a reject is an error value, not the fallback ---- */
  {
    const rejecting = { apiVersion: 1, currentPeriod: async () => { throw new Error('read failed mid-load'); } };
    const app = appWith(FILES, { 'budget-app': { api: rejecting } }, { 'budget-app': {} });
    const v = await quiet(() => B.currentBudget(app));
    eq(v.source, 'budget-app', 'a reject keeps the Budget plugin as the source');
    ok(typeof v.error === 'string' && v.error.length > 0, 'and carries the card\'s error line');
    eq(v.unavailable, 'failed');
    noFigures(v, 'reject');
    eq(app.touched.n, 0, 'the vault was not touched');

    // a payload that throws inside mapApiPeriod is a reject for this purpose too
    const malformed = { apiVersion: 1, currentPeriod: async () => ({ start: '2026-09-01' }) };
    const app2 = appWith(FILES, { 'budget-app': { api: malformed } }, { 'budget-app': {} });
    const v2 = await quiet(() => B.currentBudget(app2));
    ok(typeof v2.error === 'string' && v2.source === 'budget-app', 'a malformed payload is an error value');
    eq(app2.touched.n, 0, 'and the vault was not touched');
  }

  /* ---- 2. disabled / no usable api: no figures; not installed: no card ---- */
  {
    const disabled = appWith(FILES, {}, { 'budget-app': { id: 'budget-app' } });
    eq(B.budgetAppStatus(disabled).kind, 'disabled');
    const d = await B.currentBudget(disabled);
    eq(d.source, 'budget-app'); eq(d.unavailable, 'disabled'); ok(typeof d.error === 'string');
    noFigures(d, 'disabled'); eq(disabled.touched.n, 0, 'disabled: vault untouched');

    const noApi = appWith(FILES, { 'budget-app': {} }, { 'budget-app': {} });
    eq(B.budgetAppStatus(noApi).kind, 'no-api');
    const n = await B.currentBudget(noApi);
    eq(n.unavailable, 'no-api'); noFigures(n, 'no api'); eq(noApi.touched.n, 0, 'no api: vault untouched');

    const v2api = appWith(FILES, { 'budget-app': { api: { apiVersion: 2, currentPeriod: async () => ({}) } } }, { 'budget-app': {} });
    eq(B.budgetAppStatus(v2api).kind, 'no-api', 'an api of another version is not usable');
    noFigures(await B.currentBudget(v2api), 'api v2'); eq(v2api.touched.n, 0);

    // plugin loaded but the manifest map is missing: it is installed, plainly
    const noManifest = appWith(FILES, { 'budget-app': {} });
    eq(B.budgetAppStatus(noManifest).kind, 'no-api');

    for (const [label, app] of [
      ['no plugins registry at all', appWith(FILES)],
      ['a registry with other plugins only', appWith(FILES, { other: {} }, { other: {} })],
    ]) {
      eq(B.budgetAppStatus(app).kind, 'absent', label);
      eq(await B.currentBudget(app), null, label + ': not installed, so there is no card');
      eq(app.touched.n, 0, label + ': vault untouched');
    }

    // a ready api that answers null (no budget set up) says so: no figures
    const nullApi = appWith(FILES, { 'budget-app': { api: { apiVersion: 1, currentPeriod: async () => null } } }, { 'budget-app': {} });
    const u = await B.currentBudget(nullApi);
    eq(u.unavailable, 'unset'); noFigures(u, 'api null'); eq(nullApi.touched.n, 0, 'api null: vault untouched');
  }

  /* ---- 3. api identity and cache ---- */
  {
    const a1 = Object.assign({}, API), a2 = Object.assign({}, API);
    const app = appWith(FILES, { 'budget-app': { api: a1 } }, { 'budget-app': {} });
    eq(B.budgetApiChanged(app, a1), { changed: false, api: a1 }, 'same instance: unchanged');
    app.plugins.plugins['budget-app'] = { api: a2 };
    eq(B.budgetApiChanged(app, a1), { changed: true, api: a2 }, 'a reloaded plugin is a different instance');
    delete app.plugins.plugins['budget-app'];
    eq(B.budgetApiChanged(app, a2), { changed: true, api: null }, 'the instance disappearing is a change, to null');
    eq(B.budgetApiChanged(app, null), { changed: false, api: null }, 'nothing before, nothing now');
    eq(B.budgetApiChanged(appWith(FILES), null), { changed: false, api: null }, 'no registry at all');
    eq(B.budgetApiChanged(app, undefined), { changed: false, api: null }, 'undefined counts as no instance');

    const MAX = 60000, now = 1000000;
    const fig = { source: 'budget-app', budgeted: 1, spent: 1, available: 0 };
    const live = appWith(FILES, { 'budget-app': { api: a1 } }, { 'budget-app': {} });
    ok(B.budgetCacheUsable({ value: fig, at: now - 1000, api: a1 }, live, now, MAX), 'fresh figure from the same instance is usable');
    ok(!B.budgetCacheUsable({ value: fig, at: now - MAX, api: a1 }, live, now, MAX), 'stale is not');
    ok(!B.budgetCacheUsable({ value: fig, at: now - 1000, api: a2 }, live, now, MAX), 'a figure read from another instance is not');
    ok(!B.budgetCacheUsable({ value: fig, at: now - 1000 }, live, now, MAX), 'an untagged entry is not');
    ok(!B.budgetCacheUsable({ value: { source: 'budget-app', locked: true }, at: now, api: a1 }, live, now, MAX), 'a cached lock is never served');
    ok(!B.budgetCacheUsable({ value: { source: 'budget-app', error: 'x', unavailable: 'failed' }, at: now, api: a1 }, live, now, MAX), 'a cached error is never served');
    ok(!B.budgetCacheUsable(null, live, now, MAX));
    const gone = appWith(FILES, {}, { 'budget-app': {} });
    ok(!B.budgetCacheUsable({ value: fig, at: now, api: a1 }, gone, now, MAX), 'budget-app now disabled: its cached figure is not served');
    ok(!B.budgetCacheUsable({ value: fig, at: now, api: a1 }, appWith(FILES), now, MAX), 'budget-app now uninstalled: not served');
    ok(!B.budgetCacheUsable({ value: fig, at: now, api: null }, appWith(FILES), now, MAX), 'nor a figure tagged with no instance');
  }

  console.log(`budget-privacy OK (${checks} checks)`);
})().catch(e => { console.error(e); process.exit(1); });
