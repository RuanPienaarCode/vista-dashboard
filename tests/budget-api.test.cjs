'use strict';
/* currentBudget() asks the Budget plugin's own headless API
   (app.plugins.plugins['budget-app'].api, apiVersion 1) and reads no budget
   file itself. Not installed: null (no card). Disabled, an api of another
   version, a null answer (no budget set up) or a reject: a no-figures value
   that says why.

     node tests/budget-api.test.cjs
*/
const assert = require('node:assert');
const B = require('../src/budget');
const { todayISO } = require('../src/dates');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };

const REAL_TODAY = todayISO();

/* A vault that fails the test if anything reads it: the card's figure is the
   Budget plugin's, never a file Vista read. */
const vault = { getFiles: () => assert.fail('read the vault'), getFileByPath: () => assert.fail('read the vault'), cachedRead: () => assert.fail('read the vault') };
const withApi = api => ({ vault, plugins: { plugins: { 'budget-app': { api } }, manifests: {} } });

/* daysLeft/finished are computed against the WALL CLOCK (todayISO()), not against the api's own `asOf` — so the
   period's `end` is pinned comfortably in the future rather than to a fixed
   date this test would go stale against. */
const FAR_END = todayISO(new Date(Date.now() + 17 * 86400000));
const EXPECT_DAYS_LEFT = Math.max(0, Math.round((new Date(FAR_END) - new Date(REAL_TODAY)) / 86400000));

const API_PERIOD = {
  start: '2026-09-01', end: FAR_END, asOf: '2026-09-13', label: '1 Sep – 30 Sep, 2026',
  budgeted: 10000, spent: 4200, left: 5800,
  over: [{ category: 'Coffee', budgeted: 400, spent: 1520 }, { category: 'Food', budgeted: 7000, spent: 7300 }],
  currency: { symbol: 'R' },
  notes: ['1 account in another currency (€) is not in these figures.'],
};

(async () => {
  /* ---- 1. api present, resolves → card figures equal the api's ---- */
  {
    let calledWith = null;
    const app = withApi({ apiVersion: 1, currentPeriod: async () => { calledWith = true; return API_PERIOD; } });
    const b = await B.currentBudget(app);
    ok(calledWith, 'the api was actually asked');
    eq(b.source, 'budget-app', 'source names the api as the origin');
    eq(b.budgeted, API_PERIOD.budgeted, 'budgeted is the api\'s own, not re-derived');
    eq(b.spent, API_PERIOD.spent, 'spent is the api\'s own');
    eq(b.available, API_PERIOD.left, 'available is the api\'s own left, not budgeted-minus-spent computed twice');
    eq(b.currency, 'R', 'currency is unwrapped to the plain symbol the card\'s money() calls take');
    eq(b.periodLabel, API_PERIOD.label, 'periodLabel is the api\'s label');
    eq(b.asOfLabel, '13 Sep', 'asOfLabel is shortDate(api.asOf)');
    eq(b.finished, false, 'a period whose end is still ahead of today is not finished');
    eq(b.daysLeft, EXPECT_DAYS_LEFT, 'daysLeft counts from today (the wall clock) to the api\'s own end');
    eq(b.overCats, [
      { category: 'Coffee', budget: 400, actual: 1520, over: 1120 },
      { category: 'Food', budget: 7000, actual: 7300, over: 300 },
    ], 'over is mapped {category, budgeted, spent} -> {category, budget, actual, over}, order preserved');
    eq(b.notes, API_PERIOD.notes, 'notes pass through verbatim — the hero\'s own caveats, not a re-worded count');
  }

  /* ---- 2. api present, resolves null (Budget plugin not configured) → says so ---- */
  {
    const b = await B.currentBudget(withApi({ apiVersion: 1, currentPeriod: async () => null }));
    eq(b.unavailable, 'unset', 'null from the api is "no budget set up", not a reason to read files');
    ok(/no budget set up/.test(b.error) && b.budgeted === undefined, 'a line saying so, and no figure');
  }

  /* ---- 3. api present, rejects → an error value with no figures, and the rejection does not propagate ---- */
  {
    const app = withApi({ apiVersion: 1, currentPeriod: async () => { throw new Error('boom'); } });
    const origError = console.error;
    console.error = () => {}; // the rejection is logged; keep the test's own output clean
    let b;
    try { b = await B.currentBudget(app); } finally { console.error = origError; }
    eq(b.source, 'budget-app', 'a rejected api promise is a no-figures value');
    ok(typeof b.error === 'string' && b.budgeted === undefined && b.available === undefined, 'an error line and no figure');
  }

  /* ---- 4. no budget-app plugin at all → null: there is no card ---- */
  {
    eq(await B.currentBudget({ vault }), null, 'no plugins registry at all is "absent", not an error');
    eq(await B.currentBudget({ vault, plugins: { plugins: {}, manifests: {} } }), null, 'not installed: null');
  }

  /* ---- 4b. installed but switched off → says so, no figure ---- */
  {
    const b = await B.currentBudget({ vault, plugins: { plugins: {}, manifests: { 'budget-app': {} } } });
    eq(b.unavailable, 'disabled');
    ok(b.budgeted === undefined && typeof b.error === 'string');
  }

  /* ---- 5. budget-app running but with no `api` (an older release) → no figures ---- */
  {
    const app = { vault, plugins: { plugins: { 'budget-app': {} } } };
    eq(B.getBudgetApi(app), null, 'getBudgetApi is null when the plugin carries no api at all');
    const b = await B.currentBudget(app);
    eq(b.unavailable, 'no-api');
    ok(b.budgeted === undefined && b.available === undefined);
  }

  /* ---- 6. an api of a future, incompatible shape is not adopted, and not guessed around ---- */
  {
    const app = withApi({ apiVersion: 2, currentPeriod: async () => API_PERIOD });
    eq(B.getBudgetApi(app), null, 'apiVersion 2 is not apiVersion 1 — not adopted, not guessed at');
    const b = await B.currentBudget(app);
    eq(b.unavailable, 'no-api');
    ok(b.budgeted === undefined);
  }

  /* ---- 8. api says { locked: true } → a locked value, no figure ----
     The Budget plugin's privacy splash is up and has not been opened this
     session. The `vault` here fails the test if anything reads it. */
  {
    const b = await B.currentBudget(withApi({ apiVersion: 1, currentPeriod: async () => ({ locked: true }) }));
    eq(b, { source: 'budget-app', locked: true }, 'a locked api answer maps to the locked value — no figure field at all');
    eq(B.mapApiPeriod({ locked: true }, REAL_TODAY), { source: 'budget-app', locked: true },
      'mapApiPeriod itself owns the rule, so no other caller can map a lock into a figure');
  }

  /* ---- 9. api says noBudget → the flag rides along, available is null ---- */
  {
    const NO_BUDGET = Object.assign({}, API_PERIOD, { budgeted: 0, spent: 4200, left: null, noBudget: true, over: [] });
    const app = withApi({ apiVersion: 1, currentPeriod: async () => NO_BUDGET });
    const b = await B.currentBudget(app);
    eq(b.source, 'budget-app', 'still the api\'s own answer');
    eq(b.noBudget, true, 'noBudget is carried onto the card value');
    eq(b.available, null, 'available is null: there is no budget for anything to be left of');
    eq(b.spent, 4200, 'spent is still the api\'s own — the number the card shows in this state');
    eq(b.budgeted, 0, 'budgeted is still stated');
    eq(b.overCats, [], 'nothing is "over" a budget of nothing');
  }

  /* ---- 10. an older Budget plugin: no noBudget, no locked → exactly as before ---- */
  {
    const OLD_OVER = Object.assign({}, API_PERIOD, { budgeted: 0, spent: 4200, left: -4200, over: [] });
    const mapped = B.mapApiPeriod(OLD_OVER, REAL_TODAY);
    eq(mapped.available, -4200, 'an older payload with no noBudget keeps available = left, negative and all');
    eq(mapped.noBudget, false, 'and reads as a period with a budget, which is what that plugin claimed');
    eq(mapped.locked, undefined, 'no lock is invented for a plugin that has none');
    const current = B.mapApiPeriod(API_PERIOD, REAL_TODAY);
    eq(current.available, API_PERIOD.left, 'the ordinary payload maps exactly as in case 1');
  }

  console.log(`budget-api: ${checks} checks passed.`);
})().catch(e => { console.error(e); process.exit(1); });
