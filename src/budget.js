'use strict';
/* Left to spend this period: the Budget plugin's OWN figure, asked of its
   headless api (app.plugins.plugins['budget-app'].api, apiVersion 1).

   Vista reads no budget file itself. It used to carry a reader of the Budget
   plugin's notes as a fallback; a 2026-09-27 audit found that copy drifting
   from the real app in thirteen ways, and it could not see the plugin's
   privacy lock. The card now exists only where the Budget plugin is
   installed, and says plainly when that plugin cannot answer (switched off,
   too old, no budget set up, a failed read) instead of guessing. */

const { todayISO } = require('./dates');

function daysBetween(a, b) {
  const p = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((p(b) - p(a)) / 86400000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = iso => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

/* The Budget plugin itself, if installed and enabled and carrying the
   headless API (budget-vault's src/api.js, release 1.50.0). Version-gated on
   apiVersion rather than a feature-sniff — a future incompatible shape
   bumps the number. Returns the api or null; null covers every way of not
   having a usable one, so use budgetAppStatus() when the reason matters. */
function getBudgetApi(app) {
  const plugins = app && app.plugins && app.plugins.plugins;
  const plugin = plugins && plugins['budget-app'];
  const api = plugin && plugin.api;
  return (api && api.apiVersion === 1) ? api : null;
}

/* Why there is, or is not, a usable api — the one decision about whether
   the card can show a figure:
     absent    the Budget plugin is not installed at all: no card.
     disabled  installed, not running (no instance in plugins.plugins). No
               figure; the card says so.
     no-api    running, but with no api, or an api of another version (an older
               release, or a newer one). No figure either; the same lock
               applies and Vista cannot ask it.
     ready     a usable api; `api` is the instance.
   "Installed" is the manifest map, or a running instance (a map that is
   missing must not turn an installed plugin into an absent one). */
function budgetAppStatus(app) {
  const reg = app && app.plugins;
  const running = !!(reg && reg.plugins && reg.plugins['budget-app']);
  const installed = running || !!(reg && reg.manifests && reg.manifests['budget-app']);
  if (!installed) return { kind: 'absent', api: null };
  if (!running) return { kind: 'disabled', api: null };
  const api = getBudgetApi(app);
  return api ? { kind: 'ready', api } : { kind: 'no-api', api: null };
}

/* Did the Budget plugin's api instance change since `lastApi`? Obsidian builds
   a NEW plugin object (and so a new lock, a new onChange list) each time a
   plugin is reloaded, disabled and re-enabled or updated; a subscription made
   to the old one never hears the new one. The dashboard calls this on every
   gather and on its slow tick: on `changed` it unsubscribes from lastApi,
   subscribes to `api` (when there is one), drops the cached figure and
   re-reads. `api` is null when the instance is gone or unusable. */
function budgetApiChanged(app, lastApi) {
  const api = budgetAppStatus(app).api;
  return { changed: api !== (lastApi || null), api };
}

/* May a cached card value be shown again? `cache` is { value, at, api } where
   api is the instance the read went through. Never a lock or an error — the
   gate may have opened since, and an error is only a moment's — and never a
   figure read through another api instance. */
function budgetCacheUsable(cache, app, now, maxAgeMs) {
  if (!cache || !cache.value || !(now - cache.at < maxAgeMs)) return false;
  const v = cache.value;
  if (v.locked === true || v.error || v.unavailable) return false;
  const st = budgetAppStatus(app);
  return st.kind === 'ready' && cache.api === st.api;
}

/* The no-figures values. `error` is the line the card already prints for a
   failed read (dashboard.js renderBudget), so nothing here needs a new card
   state; `unavailable` names the cause for anything that wants to tell them
   apart. Not one figure field — see tests/budget-privacy.test.cjs. */
const UNAVAILABLE_COPY = {
  failed: 'Budget couldn\'t be read. Open Budget to show it here.',
  disabled: 'Budget is switched off. Turn it on to show it here.',
  'no-api': 'Budget can\'t share its figure with this Vista. Update both plugins to show it here.',
  unset: 'Budget has no budget set up yet. Open Budget to start one.',
};
const unavailable = why => ({ source: 'budget-app', unavailable: why, error: UNAVAILABLE_COPY[why] });

/* api.currentPeriod()'s payload, mapped onto the shape the Budget card reads
   off `state.budget`. `notes` are the caveats the Budget plugin's own hero
   prints, as full sentences, so the card repeats them rather than
   paraphrasing.

   Two answers the Budget plugin added with its 2026-10-07 audit fix
   (budget-vault src/api.js's header has the contract):
     { locked: true } — its privacy splash is up and has not been opened this
       session. Mapped to a figure-free locked value: no amount, no period.
     noBudget: true — the period has no budget yet. `left` comes as null (there
       is nothing to be left of), so `available` is null too, and the card
       prints the Budget plugin's own words instead of "Over budget".
   A Budget plugin from before either existed sends neither, and maps exactly
   as it always did: noBudget false, available = left. */
function mapApiPeriod(p, today) {
  if (p.locked === true) return { source: 'budget-app', locked: true };
  const finished = today > p.end;
  return {
    source: 'budget-app',
    start: p.start, end: p.end, asOf: p.asOf, finished,
    periodLabel: p.label,
    asOfLabel: shortDate(p.asOf),
    daysLeft: finished ? 0 : Math.max(0, daysBetween(today, p.end)),
    currency: p.currency.symbol,
    budgeted: p.budgeted, spent: p.spent, available: p.left, noBudget: p.noBudget === true,
    overCats: (p.over || []).map(o => ({ category: o.category, budget: o.budgeted, actual: o.spent, over: o.spent - o.budgeted })),
    notes: Array.isArray(p.notes) ? p.notes : [],
  };
}

/* The card's value: the Budget plugin's figure, its lock, or a no-figures
   value saying why there is none. Never rejects. */
async function currentBudget(app) {
  const status = budgetAppStatus(app);
  if (status.kind === 'absent') return null;
  if (status.kind !== 'ready') return unavailable(status.kind);
  try {
    /* A lock comes back as the card's locked value (mapApiPeriod) — no figure. */
    const period = await status.api.currentPeriod();
    return period ? mapApiPeriod(period, todayISO()) : unavailable('unset');
  } catch (e) {
    console.error('vista budget: budget-app api.currentPeriod() failed', e);
    return unavailable('failed');
  }
}

/* "R 12 345" — whole units with thin-space thousands; cents only under 100. */
function money(n, symbol) {
  const v = Math.abs(Number(n) || 0);
  const sign = n < 0 ? '−' : '';
  const whole = v >= 100 ? Math.round(v).toString() : v.toFixed(2);
  const [i, f] = whole.split('.');
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${symbol || ''}${symbol && /[A-Za-z]$/.test(symbol) ? ' ' : ''}${grouped}${f ? ',' + f : ''}`;
}

module.exports = {
  currentBudget, money, getBudgetApi, mapApiPeriod, budgetAppStatus, budgetApiChanged, budgetCacheUsable,
};
