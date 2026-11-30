'use strict';
/* The dashboard's controller, one per view: it owns the state, search, stats,
   the Rhythm / Budget / Tasks reads and their races, the background and the
   effect, and what every tap does. React and Chakra UI v3 draw it
   (src/ui/App.jsx, mounted by src/ui/mount.jsx); each render*() below tells
   the screen to draw again from `state`, which it reads through
   useSyncExternalStore. The preview harness runs the same code. */

const obsidian = require('obsidian');
const { Notice, Platform, Menu } = obsidian;
const D = require('./dates');
const S = require('./search');
const { computeStats, fmtNum, fmtBytes } = require('./stats');
const B = require('./background');
const E = require('./effects');
const T = require('./tiles');
const A = require('./actions');
const { TileModal, ListModal, ReminderModal } = require('./modals');
const RH = require('./rhythm');
const RA = require('./rhythm-api');
const CAL = require('./calendar');
const BG = require('./budget');
const TK = require('./tasks');
const NU = require('./nudge');
const GY = require('./gym');
const W = require('./weather');

const RESULT_LIMIT = 8;
const CONTENT_LIMIT = 4;
const STATS_FRESH_MS = 60 * 1000;
/* How many reminders the card shows before it starts counting the rest. */
const NUDGE_LIMIT = 5;

/* What tapping a calendar day should do, decided once and asked everywhere
   (the cell's hint text and the tap handler both need the same answer).
   A day that already has a journal note always opens it, any day. A day
   without one is only ever created going forward — today or later — never
   backdated by a tap on a past square, which would otherwise conjure a
   journal entry for a day that never got one. */
function dayTapAction(iso, today, exists) {
  if (exists) return 'open';
  return iso >= today ? 'create' : 'none';
}

/* Reordering the visible cards must not push every hidden widget to the
   end: a drag only ever sees (and can only reorder) the cards on screen, so
   `visible` here is that new arrangement, and `fullOrder` is the saved order
   including whatever is hidden. Walking fullOrder and substituting the next
   visible key at each visible slot keeps every hidden key in the relative
   position it already held, while the visible ones take their new places. */
function mergeWidgetOrder(fullOrder, visible) {
  const visibleSet = new Set(visible);
  const queue = visible.slice();
  const merged = (fullOrder || []).map(k => (visibleSet.has(k) ? queue.shift() : k));
  return merged.concat(queue);
}

/* What the Budget card's headline says, decided once from currentBudget()'s
   value (src/budget.js) so the three states are testable without a DOM
   (tests/budget-card.test.cjs):
     locked   — the Budget plugin's privacy splash is up and has not been
                opened this session. A label and NO figure: not the amount,
                not the period, not a tooltip.
     noBudget — the period has no budget yet. The Budget plugin's own hero
                reads "New period — nothing budgeted yet" over what has been
                spent; this card read "Over budget R X" for the same state,
                since a budget of 0 minus the spend is negative. So the number
                is what was spent, and there is no meter — a meter of spend
                against nothing is a full bar with no meaning (the hero's own
                reasoning), and it cannot draw an overflow mark either.
     figure   — left to spend, or over budget when negative, as before.
   An older Budget plugin sends neither flag, which reads as `figure` —
   exactly what this card did before the two existed. Vista's own reader
   (src/budget.js's computeBudget) sends noBudget too, by the Budget
   plugin's own test, and never `locked` — it has no lock to honour. */
function budgetHeadline(b) {
  /* Defence in depth: renderBudget prints `b.error` before it ever asks, but
     an error value must never reach the figure branch below (it carries no
     `available`, so it would read as "Over budget"). */
  if (b.error) return { state: 'error' };
  if (b.locked === true) return { state: 'locked', label: 'Budget locked' };
  if (b.noBudget === true) return { state: 'noBudget', amount: b.spent, label: 'Nothing budgeted yet', over: false, meter: false };
  const over = b.available < 0;
  return { state: 'figure', amount: Math.abs(b.available), label: over ? 'Over budget' : 'Left to spend', over, meter: true };
}

/* The Budget card's 60-second cache, as a dashboard stops. A figure from the
   Budget plugin is only as current as the onChange subscription that hears
   its lock close (see start()), and that subscription ends with this
   dashboard — so its figure is dropped, or a dashboard opened inside the
   minute would show again a figure cached before the splash closed. A cached
   lock goes too, or a gate opened meanwhile would still read as locked.
   Vista's own count has no lock to honour and keeps its cache as before. */
function budgetCacheAfterStop(cache) {
  return cache && cache.value && cache.value.source === 'budget-app' ? null : cache;
}

/* Does the Budget card belong on the page? Vista's own reader needs a folder
   with a Settings.md; the Budget plugin's api needs only the plugin. So a
   budget-app user with the folder setting left blank still gets the card —
   including its locked / switched-off / can't-share states, which print no
   figure — and only an install of neither gets nothing. */
function showBudgetCard(app, s) {
  if (s.showBudget === false) return false;
  return BG.budgetAvailable(app, s.budgetFolder) || BG.budgetAppStatus(app).kind !== 'absent';
}

/* The note for a task the Tasks lane refused to tick, in one place so the
   wording is testable. `r` is toggleTask()'s { ok:false, reason, message }. */
function taskRefusedNotice(r) {
  if (r && r.reason === 'line-changed') return 'Vista: that task line has changed — open the note.';
  return 'Vista: ' + ((r && r.message) || 'could not update that task.');
}

/* The note for a Rhythm tick that did not happen. `res` is Rhythm's
   practices.tick() refusal: { ok:false, reason:'unreadable', key },
   'done-that-day', 'changed', 'name', 'bad-ref', or anything else it may say. */
function rhythmRefusedNotice(res) {
  if (res && res.reason === 'unreadable') return `Vista: the "${res.key}" line in today's Rhythm log is in a form Rhythm can't read, so it left the note alone. Open that day's note in Rhythm/Log and fix the line.`;
  if (res && (res.reason === 'changed' || res.reason === 'bad-ref')) return 'Vista: that practice changed in Rhythm — try again.';
  if (res && res.reason === 'done-that-day') return 'Vista: Rhythm already has that practice done for that day.';
  return 'Vista: could not write that tick to the Rhythm log.';
}

/* What a Rhythm-backed card says when Rhythm is installed but cannot answer.
   (Not installed at all is different: the card is hidden, not apologetic.) */
function rhythmUnavailableText(kind, what) {
  if (kind === 'disabled') return `Rhythm is installed but switched off. Enable it to see ${what}.`;
  return `This version of Rhythm cannot share ${what} with Vista. Update Rhythm.`;
}

/* Rhythm ticks the card has drawn but the vault has not yet confirmed. One
   entry per practice name (a single slot lost the first of two quick ticks):
   name -> { on, settled }. `settled` flips once the write has landed; only a
   settled entry may be dropped when a re-read comes back, or a refresh that
   raced an in-flight write would un-tick the row it was still writing. */
function overlayPending(focus, pending) {
  return (focus || []).map(r => {
    const p = pending && pending.get(r.name);
    return p ? Object.assign({}, r, { done: p.on }) : r;
  });
}
function settledPending(pending) {
  return [...pending].filter(([, e]) => e.settled);
}
function dropSettled(pending, snapshot) {
  for (const [name, entry] of snapshot) if (pending.get(name) === entry) pending.delete(name);
}

/* Light or dark, as Obsidian has it: the body's theme class. Only the plain
   look reads it (its status inks); the glass is the same in both. */
function readDark() {
  return typeof document !== 'undefined' && !!document.body && !!document.body.classList && document.body.classList.contains('theme-dark');
}

/* The pane's width, not the window's, decides the layout (a narrow split on
   a wide screen is narrow). 0 means not measured yet (a hidden leaf, the
   test DOM): treated as wide. */
const NARROW_MAX = 760;
const MID_MAX = 1000;

function mountDashboard(view) {
  const plugin = view.plugin;
  const app = plugin.app;
  const root = view.contentEl;
  const settings = () => plugin.settings;
  const isMobile = !!(Platform && Platform.isMobile);
  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const sessionSeed = 'open-' + Math.random().toString(36).slice(2);

  const state = {
    query: '', results: [], content: [], sel: -1, resultsOpen: false,
    editing: false, stats: null, statsBusy: false,
    photos: [], photo: null, entries: [],
    rhythm: null, rhythmPending: new Map(),
    calOpen: false, calMonth: null,
    budget: null, budgetBusy: false, budgetQueued: false,
    calEvents: new Map(),
    tasks: null, gym: null, nudge: null, nudgeBusy: false, nudgeQueued: false, weather: null, weatherKey: null, weatherBusy: false, weatherQueued: false, wxOpen: false, hidden: new Set(),
    /* what the screen draws that used to be classes and inline styles */
    cols: [], plain: false, dark: readDark(), narrow: false, mid: false, enter: false,
    bgLayers: [{}, {}], bgFront: -1, dimTop: 0.26, dimBot: 0.55, photoLabel: '',
    /* a drag in progress: the card (or tile) and the order it is previewing */
    dragKey: null, dragOrder: null, tileDrag: null, tileLayout: null,
  };
  /* Nodes the React screen hands back (src/ui/App.jsx): the popups' outside-
     click checks, focus, the canvas, and the drags read them. */
  const refs = {};
  let fx = null, searchTimer = null, contentTimer = null, statsTimer = null, rhythmTimer = null, budgetTimer = null, nudgeTimer = null, unsubscribeBudgetApi = null, stopped = false;
  /* Which Budget plugin instance we are subscribed to, and a counter that goes
     up whenever that instance changes: a read that started against the old
     one must not land on the card (see gatherBudget). */
  let subscribedApi = null, budgetEpoch = 0;
  /* Newest rhythmToday() wins; and whether the first load has been started. */
  let rhythmSeq = 0, rhythmKicked = false, staleWeatherKick = null;
  /* The Rhythm plugin builds a NEW api object each time it is reloaded; the
     link keeps one onChange subscription on whichever instance is current
     (src/rhythm-api.js). rhythmEpoch goes up whenever that changes, so a read
     that began against the old instance cannot land on a card. */
  let rhythmEpoch = 0, uiReady = false;
  /* month -> the token of the newest events request for it. */
  const calReq = new Map();
  const rhythmLink = RA.createRhythmLink(app, () => onRhythmChange());
  /* The in-progress card/tile drag's own teardown, so ctl.stop() can cancel
     it if the view closes mid-gesture instead of leaving document-level
     listeners and timers behind. Only one drag runs at a time. */
  let activeDragCancel = null;
  /* Tiles whose next click must be swallowed: the click that ends a drag, or
     the tap at the end of a swipe that scrolled the page. */
  const tileDragged = new Set();
  /* The local calendar day the cards were last drawn for, so the 15s tick
     (and a resume from background) can tell a page left open overnight. */
  let lastRenderDay = D.todayISO();
  let unmountUi = null, ro = null, mo = null;

  /* ---- the screen subscribes here ---------------------------------------
     Every render*() below used to rebuild its part of the DOM; now each one
     tells the screen to draw again from `state`. */
  const listeners = new Set();
  let version = 0;
  function emit() { version++; for (const fn of Array.from(listeners)) fn(); }
  const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  const snapshot = () => version;

  /* ---- shell ------------------------------------------------------------ */

  function onRootMouseDown(e) {
    if (state.calOpen && !(refs.cal && refs.cal.contains(e.target)) && !(refs.sub && refs.sub.contains(e.target))) toggleCalendar(false);
    if (state.wxOpen && !(refs.wx && refs.wx.contains(e.target)) && !(refs.weather && refs.weather.contains(e.target))) toggleWeather(false);
    if (!(refs.searchWrap && refs.searchWrap.contains(e.target))) showResults(false);
  }
  function onRootKeyDown(e) {
    if (e.key !== 'Escape') return;
    if (state.calOpen) { toggleCalendar(false); if (refs.sub) refs.sub.focus(); }
    if (state.wxOpen) { toggleWeather(false); if (refs.weather) refs.weather.focus(); }
  }

  function measure() {
    const w = root.clientWidth || 0;
    const narrow = w > 0 && w <= NARROW_MAX, mid = w > 0 && w <= MID_MAX;
    if (narrow !== state.narrow || mid !== state.mid) { state.narrow = narrow; state.mid = mid; emit(); }
  }

  function syncTheme() { const d = readDark(); if (d !== state.dark) { state.dark = d; emit(); } }

  function buildShell() {
    root.classList.add('vs-root');
    state.enter = !reduced;
    /* Loaded here, not at the top: the pure helpers this file exports are
       required by plain-node tests that have no JSX loader. */
    const { mountApp } = require('./ui/mount');
    unmountUi = mountApp(root, ui);
    measure();
    if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => measure()); ro.observe(root); }
    if (typeof MutationObserver === 'function' && document.body) {
      try { mo = new MutationObserver(() => syncTheme()); mo.observe(document.body, { attributes: true, attributeFilter: ['class'] }); } catch (e) { mo = null; }
    }
    root.addEventListener('mousedown', onRootMouseDown);
    root.addEventListener('keydown', onRootKeyDown);
    if (!reduced) setTimeout(() => { if (!stopped) { state.enter = false; emit(); } }, 1200);
  }

  /* ---- header ----------------------------------------------------------- */

  /* The greeting, the date and the clock are drawn from the time at render. */
  function renderHeader() { emit(); }

  function vaultName() {
    try { return app.vault.getName ? app.vault.getName() : ''; } catch (e) { return ''; }
  }

  /* ---- capture ---------------------------------------------------------- */

  async function capture(input) {
    const text = input.value.trim();
    if (!text) return;
    input.disabled = true;
    try {
      const f = await A.captureToJournal(app, settings(), text);
      input.value = '';
      new Notice(`Captured into ${f.basename}.`);
    } catch (e) {
      console.error('vista capture', e);
      new Notice('Vista: could not write to today\'s journal.');
    } finally { input.disabled = false; input.focus(); }
  }

  /* ---- weather ---------------------------------------------------------- */

  const WEATHER_FRESH_MS = 30 * 60 * 1000;

  function requestJson(url) {
    if (typeof obsidian.requestUrl === 'function') return obsidian.requestUrl({ url }).then(r => r.json);
    return fetch(url).then(r => r.json());
  }

  /* The forecast to draw: this view's own, if it is for the place and unit
     that are set now, else whatever this device cached for them. The cache
     lives per device (plugin.loadWeatherCache) and is already filtered to the
     current place and unit; a forecast held in memory from before the place
     changed is not. */
  function currentWeather() {
    const s = settings();
    if (state.weather && state.weatherKey === `${s.weatherLocation}|${s.weatherUnit}`) return state.weather;
    return plugin.loadWeatherCache().last;
  }

  function weatherPlace() { return plugin.loadWeatherCache().geo; }

  function renderWeather() {
    const s = settings();
    const w = currentWeather();
    if (s.showWeather !== false && w && !w.error) {
      const view = W.forecastView(w, Date.now());
      /* A forecast from an earlier day: ask for a fresh one — once per stale
         forecast, so a refresh that fails (offline) is not retried in a tight
         loop from here. */
      if (view.stale && !state.weatherBusy && staleWeatherKick !== w.at) {
        staleWeatherKick = w.at;
        setTimeout(() => { if (!stopped) loadWeather(true); }, 0);
      }
    }
    emit();
  }

  /* Settings saves weatherLocation on every keystroke and refreshes every
     view, so a load can already be in flight for "C" when "Ca" lands. The
     in-flight request only ever reads the location it started with — it
     must, `s` below is one snapshot — so a location typed while busy would
     otherwise be dropped for good: nothing was left to ask for it again.
     Queuing here means the settled value always gets its own request once
     the in-flight one clears, instead of Vista quietly settling on whatever
     the user had typed by the time the FIRST keystroke's request landed. */
  async function loadWeather(force) {
    const s = settings();
    if (s.showWeather === false || !(s.weatherLocation || '').trim()) { state.weather = null; renderWeather(); return; }
    const cache = plugin._weatherCache;
    const key = `${s.weatherLocation}|${s.weatherUnit}`;
    if (!force && cache && cache.key === key && Date.now() - cache.at < WEATHER_FRESH_MS) { state.weather = cache.data; state.weatherKey = key; renderWeather(); return; }
    if (state.weatherBusy) { state.weatherQueued = true; return; }
    state.weatherBusy = true;
    const startedKey = key;
    /* What the place field said when this request began: the answers below
       are only kept if it still says so. */
    const q = s.weatherLocation.trim();
    const unit = s.weatherUnit || 'c';
    const unchanged = () => `${settings().weatherLocation}|${settings().weatherUnit}` === startedKey;
    renderWeather();
    try {
      let geo = plugin.loadWeatherCache().geo;
      if (!geo || geo.query !== q) {
        const g = await W.geocode(requestJson, q);
        if (!g) throw new Error('place not found');
        /* Typed over while we waited: these coordinates are for a place that
           is no longer the one set. The finally below sees the key changed
           and asks again for the new one. */
        const accepted = W.acceptGeo(q, settings().weatherLocation, g);
        if (!accepted) return;
        geo = accepted;
        plugin.saveWeatherCache({ geo });
      }
      const data = await W.fetchWeather(requestJson, geo.lat, geo.lon, unit);
      if (!unchanged()) return;
      state.weather = data;
      state.weatherKey = startedKey;
      plugin._weatherCache = { key, at: Date.now(), data };
      /* Per device, outside data.json: no settings write on a fetch. */
      plugin.saveWeatherCache({ geo, last: data });
    } catch (e) {
      console.error('vista weather', e);
      if (unchanged() && !currentWeather()) {
        state.weather = { error: /not found/.test(String(e && e.message)) ? 'Place not found' : 'Weather unavailable' };
        state.weatherKey = startedKey;
      }
    } finally {
      state.weatherBusy = false;
      if (!stopped) renderWeather();
      const settledKey = `${settings().weatherLocation}|${settings().weatherUnit}`;
      const rerun = state.weatherQueued || settledKey !== startedKey;
      state.weatherQueued = false;
      if (!stopped && rerun) loadWeather(true);
    }
  }

  /* ---- the week, under the weather --------------------------------------- */

  function toggleWeather(on) {
    state.wxOpen = on === undefined ? !state.wxOpen : !!on;
    if (state.wxOpen && state.calOpen) toggleCalendar(false);
    emit();
    if (!state.wxOpen) return;
    /* A forecast saved by an older version has no week in it: fetch one. */
    const w = currentWeather();
    if (!w || !Array.isArray(w.days) || !w.days.length) loadWeather(true);
  }

  function openMoreWeather() {
    const geo = weatherPlace();
    if (geo && isFinite(geo.lat) && isFinite(geo.lon)) window.open(W.moreInfoUrl(geo.lat, geo.lon));
  }

  /* ---- calendar --------------------------------------------------------- */

  function toggleCalendar(on) {
    state.calOpen = on === undefined ? !state.calOpen : !!on;
    if (state.calOpen && !state.calMonth) state.calMonth = D.todayISO();
    if (!state.calOpen) state.calMonth = null;
    if (state.calOpen) renderCalendar(); else emit();
  }

  function shiftCalendar(delta) {
    state.calMonth = delta ? CAL.shiftMonth(state.calMonth || D.todayISO(), delta) : D.todayISO();
    renderCalendar();
  }

  /* Days that have a journal note, and days with a Rhythm event. Journal
     days come from the vault (they are Vista's own: the daily notes). Events
     come from Rhythm's api, which answers asynchronously: the month's events
     are cached here, drawn when they arrive, and fetched again when Rhythm
     says something changed. Until they land the month shows no event dots.
     Pure: the fetch is started by renderCalendar(), not by drawing. */
  function calendarMarks(monthKey) {
    const journal = new Set();
    /* The same day-set capture, the Today tile and the streak use: one rule
       (src/actions.js journalDays) for which note is a day's journal. */
    for (const iso of A.journalDays(app.vault.getFiles(), settings().journalFolder).keys()) {
      if (iso.startsWith(monthKey)) journal.add(iso);
    }
    return { journal, events: state.calEvents.get(monthKey) || new Map() };
  }

  function loadCalEvents(monthKey, force) {
    if (stopped || (calReq.has(monthKey) && !force)) return;
    const api = RA.getRhythmApi(app);
    const range = CAL.monthRange(monthKey + '-01');
    if (!api || !range) return;
    const token = {}, epoch = rhythmEpoch;
    calReq.set(monthKey, token);
    RA.eventsByDate(api, range.from, range.to).then(map => {
      if (stopped || epoch !== rhythmEpoch || calReq.get(monthKey) !== token) return;
      state.calEvents.set(monthKey, map);
      if (state.calOpen && CAL.monthKey(state.calMonth || D.todayISO()) === monthKey) renderCalendar();
    }).catch(e => {
      console.error('vista rhythm events', e);
    }).then(() => { if (calReq.get(monthKey) === token) calReq.delete(monthKey); });
  }

  /* Rhythm said something changed: forget every month but the one on screen
     (kept so its dots do not blink off) and fetch that one again. */
  function refreshCalEvents() {
    const shown = state.calOpen ? CAL.monthKey(state.calMonth || D.todayISO()) : null;
    for (const k of [...state.calEvents.keys()]) if (k !== shown) state.calEvents.delete(k);
    calReq.clear();
    if (shown) loadCalEvents(shown, true);
  }

  function renderCalendar() {
    const monthKey = CAL.monthKey(state.calMonth || D.todayISO());
    if (!state.calEvents.has(monthKey)) loadCalEvents(monthKey);
    emit();
  }

  /* A note that exists always opens, any day. A day with none only ever
     creates one going forward (today or later) — a tap on a bare past
     square does nothing but say why, rather than conjuring a journal entry
     for a day that never had one. */
  async function openDay(iso, exists) {
    const action = dayTapAction(iso, D.todayISO(), exists);
    if (action === 'none') { new Notice(`Vista: no journal note for ${iso}.`); return; }
    toggleCalendar(false);
    try { await A.openDailyFor(app, settings(), iso); }
    catch (e) { console.error('vista day', e); new Notice('Vista: could not open that day.'); }
  }

  /* ---- search ----------------------------------------------------------- */

  function buildIndex() {
    const files = app.vault.getFiles();
    state.entries = files.map(f => {
      let aliases = [];
      if (f.extension === 'md') {
        try { const c = app.metadataCache.getFileCache(f); aliases = S.aliasesOf(c && c.frontmatter); } catch (e) { aliases = []; }
      }
      const slash = f.path.lastIndexOf('/');
      return { file: f, basename: f.basename, path: f.path, extension: f.extension, folder: slash > 0 ? f.path.slice(0, slash) : '', mtime: f.stat ? f.stat.mtime : 0, aliases };
    });
  }

  function matcherFactory() {
    /* Obsidian 1.15+: prepareFuzzySearch ignores accents ('cafe' finds 'café') — wanted for vault search. */
    return typeof obsidian.prepareFuzzySearch === 'function' ? q => obsidian.prepareFuzzySearch(q) : null;
  }

  function setQuery(q) {
    state.query = q;
    if (searchTimer) clearTimeout(searchTimer);
    if (contentTimer) clearTimeout(contentTimer);
    if (!q.trim()) { state.results = []; state.content = []; state.sel = -1; state.resultsOpen = false; emit(); return; }
    emit();
    searchTimer = setTimeout(() => {
      if (!state.entries.length) buildIndex();
      state.results = S.rank(state.entries, q, matcherFactory(), RESULT_LIMIT);
      state.sel = state.results.length ? 0 : -1;
      state.resultsOpen = true;
      emit();
    }, 50);
    contentTimer = setTimeout(() => searchContent(q), 260);
  }

  function omnisearchApi() {
    try { const p = app.plugins && app.plugins.plugins && app.plugins.plugins.omnisearch; return p && p.api && typeof p.api.search === 'function' ? p.api : null; } catch (e) { return null; }
  }

  async function searchContent(q) {
    const api = omnisearchApi();
    if (!api || q.trim().length < 2) { state.content = []; emit(); return; }
    try {
      const res = await api.search(q);
      if (stopped || state.query !== q) return;
      const seen = new Set(state.results.map(r => r.entry.path));
      state.content = (res || []).filter(r => r && r.path && !seen.has(r.path)).slice(0, CONTENT_LIMIT).map(r => ({
        path: r.path, basename: r.basename || r.path.slice(r.path.lastIndexOf('/') + 1).replace(/\.md$/, ''),
        excerpt: String(r.excerpt || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
      }));
      emit();
    } catch (e) { state.content = []; }
  }

  function allRows() {
    const rows = state.results.map(r => ({ kind: 'file', path: r.entry.path, file: r.entry.file, r }));
    for (const c of state.content) rows.push({ kind: 'content', path: c.path, c });
    rows.push({ kind: 'everything' });
    return rows;
  }

  function showResults(on) {
    const next = !!on && !!state.query.trim();
    if (next !== state.resultsOpen) { state.resultsOpen = next; emit(); }
  }

  function select(i, scrollTo) {
    const n = allRows().length;
    if (!n) return;
    const sel = ((i % n) + n) % n;
    if (sel !== state.sel) { state.sel = sel; emit(); }
    if (scrollTo) setTimeout(() => {
      const nodes = refs.results ? refs.results.querySelectorAll('.vs-result') : [];
      const node = nodes[state.sel];
      if (node && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
    }, 0);
  }

  async function openRow(row, e) {
    if (!row) return;
    const q = state.query.trim();
    if (row.kind === 'everything') { A.openGlobalSearch(app, q); return; }
    const mode = e && (e.metaKey || e.ctrlKey) ? 'tab' : undefined;
    const file = row.file || app.vault.getFileByPath(row.path);
    if (!file) { new Notice('Vista: that file has moved.'); return; }
    showResults(false);
    await A.openFile(app, settings(), file, mode);
  }

  function onSearchKey(e) {
    const rows = allRows();
    if (e.key === 'ArrowDown') { e.preventDefault(); select(state.sel + 1, true); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); select(state.sel - 1, true); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (state.query) setQuery(''); else if (refs.searchInput) refs.searchInput.blur(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!state.query.trim()) return;
      if (e.shiftKey) { A.openGlobalSearch(app, state.query.trim()); return; }
      const row = rows[state.sel >= 0 ? state.sel : 0];
      openRow(row, e);
    }
  }

  /* ---- editing: hide and restore widgets ---------------------------------- */

  /* Everything on the page that can be hidden, keyed by its settings flag. */
  const WIDGETS = [
    { flag: 'showCapture', name: 'Quick capture' },
    { flag: 'showBudget', name: 'Budget' },
    { flag: 'showRhythm', name: 'Today from Rhythm' },
    { flag: 'showTasks', name: 'Tasks' },
    { flag: 'showNudge', name: 'Reminders' },
    { flag: 'showGym', name: 'Gym' },
    { flag: 'showRecent', name: 'Recent' },
    { flag: 'showStats', name: 'Vault stats' },
  ];

  async function setFlag(flag, on) {
    settings()[flag] = on;
    try { await plugin.saveSettings(); } catch (e) { console.error('vista hide', e); }
    plugin.refreshViews();
  }

  async function setGroupHidden(group, hidden) {
    const set = new Set(settings().hiddenGroups || []);
    if (hidden) set.add(group); else set.delete(group);
    settings().hiddenGroups = [...set];
    try { await plugin.saveSettings(); } catch (e) { console.error('vista hide group', e); }
    plugin.refreshViews();
  }

  /* In edit mode: chips for everything hidden, click to restore. */
  function hiddenItems() {
    const s = settings();
    const items = [];
    for (const w of WIDGETS) if (s[w.flag] === false) items.push({ name: w.name, restore: () => setFlag(w.flag, true) });
    for (const g of s.hiddenGroups || []) items.push({ name: g + ' tiles', restore: () => setGroupHidden(g, false) });
    return items;
  }

  const SIZES = ['small', 'normal', 'wide'];
  const SIZE_TITLE = { small: 'Small — a quarter of the row', normal: 'Medium — half the row', wide: 'Wide — the full row' };
  const DEFAULT_SIZES = { budget: 'normal', rhythm: 'normal', tasks: 'normal', nudge: 'normal', gym: 'small', recent: 'small', stats: 'wide' };

  function widgetSize(key) {
    const s = (settings().widgetSizes || {})[key];
    return SIZES.includes(s) ? s : DEFAULT_SIZES[key] || 'normal';
  }

  async function setWidgetSize(key, size) {
    if (!settings().widgetSizes) settings().widgetSizes = {};
    settings().widgetSizes[key] = size;
    try { await plugin.saveSettings(); } catch (e) { console.error('vista size', e); }
    plugin.refreshViews();
  }

  const WIDGET_KEYS = ['budget', 'rhythm', 'tasks', 'nudge', 'gym', 'recent', 'stats'];
  const WIDGET_NAME = { budget: 'Budget', rhythm: 'Today from Rhythm', tasks: 'Tasks', nudge: 'Reminders', gym: 'Gym', recent: 'Recent', stats: 'Vault stats' };
  const WIDGET_FLAG = { budget: 'showBudget', rhythm: 'showRhythm', tasks: 'showTasks', nudge: 'showNudge', gym: 'showGym', recent: 'showRecent', stats: 'showStats' };

  function widgetOrder() {
    const saved = (settings().widgetOrder || []).filter(k => WIDGET_KEYS.includes(k));
    return [...saved, ...WIDGET_KEYS.filter(k => !saved.includes(k))];
  }

  async function saveOrder(order) {
    settings().widgetOrder = order.filter(k => WIDGET_KEYS.includes(k));
    try { await plugin.saveSettings(); } catch (e) { console.error('vista order', e); }
    plugin.refreshViews();
  }

  async function moveWidget(key, delta) {
    const order = widgetOrder();
    const i = order.indexOf(key);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return;
    order.splice(i, 1); order.splice(j, 0, key);
    await saveOrder(order);
  }

  function widgetMenu(e, key) {
    if (typeof Menu !== 'function') { setFlag(WIDGET_FLAG[key], false); return; }
    const menu = new Menu();
    const cur = widgetSize(key);
    const order = widgetOrder(), at = order.indexOf(key);
    for (const sz of SIZES) menu.addItem(i => { i.setTitle(SIZE_TITLE[sz]).setIcon(sz === 'small' ? 'minimize-2' : sz === 'wide' ? 'maximize-2' : 'square').onClick(() => setWidgetSize(key, sz)); if (i.setChecked && sz === cur) i.setChecked(true); });
    if (menu.addSeparator) menu.addSeparator();
    menu.addItem(i => { i.setTitle('Move earlier').setIcon('arrow-up').onClick(() => moveWidget(key, -1)); if (i.setDisabled && at <= 0) i.setDisabled(true); });
    menu.addItem(i => { i.setTitle('Move later').setIcon('arrow-down').onClick(() => moveWidget(key, 1)); if (i.setDisabled && at >= order.length - 1) i.setDisabled(true); });
    if (menu.addSeparator) menu.addSeparator();
    menu.addItem(i => i.setTitle('Hide ' + WIDGET_NAME[key]).setIcon('eye-off').onClick(() => setFlag(WIDGET_FLAG[key], false)));
    if (menu.showAtMouseEvent) menu.showAtMouseEvent(e); else if (menu.showAtPosition) menu.showAtPosition({ x: e.clientX, y: e.clientY });
  }

  /* Pointer drag on the grip: the card follows the pointer and swaps places
     with whichever card it is over; the new order is saved on release.
     The order being previewed lives in state.dragOrder and the screen draws
     the cards in it — React owns the nodes, so they are never moved by hand.
     The listeners live on the document, not the grip: the lifted card carries
     pointer-events:none, and a redraw can release any capture the grip held. */
  function startDrag(e, key) {
    if (!state.editing || (e.button !== undefined && e.button !== 0)) return;
    const card = refs.cols ? refs.cols.querySelector(`.vs-card[data-key="${key}"]`) : null;
    if (!card) return;
    e.preventDefault();
    const id = e.pointerId;
    let sx = e.clientX, sy = e.clientY, moved = false;
    state.dragKey = key;
    state.dragOrder = state.cols.slice();
    /* the lifted card must not shadow the card underneath from elementFromPoint */
    card.style.pointerEvents = 'none';
    emit();
    /* If the view closes mid-drag, ctl.stop() calls this instead of letting
       the gesture finish on a document that has been cleared out from under
       it — otherwise these listeners outlive the view. */
    const cleanup = () => {
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onUp, true);
      card.style.transform = '';
      card.style.pointerEvents = '';
      state.dragKey = null;
      state.dragOrder = null;
      activeDragCancel = null;
      if (!stopped) emit();
    };
    const onMove = ev => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      card.style.transform = `translate(${dx}px, ${dy}px)`;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const target = under && under.closest ? under.closest('.vs-cols > .vs-card') : null;
      const tkey = target && target.dataset ? target.dataset.key : null;
      if (!tkey || tkey === key || !state.dragOrder) return;
      const order = state.dragOrder.slice();
      const after = order.indexOf(tkey) > order.indexOf(key);
      order.splice(order.indexOf(key), 1);
      const at = order.indexOf(tkey);
      order.splice(after ? at + 1 : at, 0, key);
      state.dragOrder = order;
      emit();
      /* the card now sits in a new slot: re-anchor so it stays under the pointer */
      sx = ev.clientX; sy = ev.clientY;
      card.style.transform = '';
    };
    const onUp = async ev => {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== id) return;
      const order = (state.dragOrder || []).slice();
      cleanup();
      if (!moved) return;
      await saveOrder(mergeWidgetOrder(widgetOrder(), order));
    };
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onUp, true);
    activeDragCancel = cleanup;
  }

  function setEditing(on) {
    state.editing = !!on;
    emit();
  }

  /* ---- tiles ------------------------------------------------------------ */

  /* The groups on the page and the index of each tile in the saved list. */
  function tileLayout() {
    const tiles = T.resolveTiles(settings());
    return T.groupTiles(tiles).map(g => ({ group: g.group, indices: g.tiles.map(t => tiles.indexOf(t)) }));
  }

  function renderTiles() { emit(); }

  function tileClick(t, index, e) {
    if (tileDragged.has(index)) { tileDragged.delete(index); return; }
    if (state.editing) { new TileModal(app, t, nt => { const all = T.resolveTiles(settings()).slice(); all[index] = nt; saveTiles(all); }).open(); return; }
    A.runTile(app, settings(), t, e && (e.metaKey || e.ctrlKey) ? 'tab' : undefined);
  }

  function removeTile(index) {
    const all = T.resolveTiles(settings()).slice();
    all.splice(index, 1);
    saveTiles(all);
  }

  function addTile() {
    new TileModal(app, null, t => saveTiles([...T.resolveTiles(settings()), t])).open();
  }

  /* Drag a tile within its group or into another. Mouse: drag after 4px.
     Touch: hold 200ms first, so a quick swipe still scrolls the page. The
     arrangement being previewed is state.tileLayout; the screen draws the
     groups from it. Listeners live on the document: the tile carries
     pointer-events:none while lifted. */
  function startTileDrag(e, index) {
    if (!state.editing || (e.button !== undefined && e.button !== 0)) return;
    const tile = refs.tiles ? refs.tiles.querySelector(`.vs-tile[data-index="${index}"]`) : null;
    if (!tile) return;
    const touch = e.pointerType === 'touch';
    const id = e.pointerId;
    let armed = !touch, moved = false, sx = e.clientX, sy = e.clientY;
    const armTimer = touch ? setTimeout(() => { armed = true; state.tileDrag = index; emit(); }, 200) : null;
    /* The tile's touch-action is pan-y, so an un-armed swipe scrolls the page as
       usual; once the hold arms the drag we take the gesture over by cancelling
       the browser's pan. touch-action is fixed for the life of a gesture, so
       preventing touchmove is the only way to reclaim it — and it only works
       while the pan has not started, which the 200ms still hold guarantees. */
    const onTouchMove = ev => { if (armed && ev.cancelable) ev.preventDefault(); };
    /* Same reason startDrag tracks activeDragCancel: if the view closes
       mid-drag, ctl.stop() must be able to cancel this — the hold timer and
       the document listeners otherwise outlive the view entirely. */
    const done = () => {
      if (armTimer) clearTimeout(armTimer);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onUp, true);
      document.removeEventListener('touchmove', onTouchMove, true);
      tile.style.transform = '';
      tile.style.pointerEvents = '';
      const was = state.tileDrag !== null || state.tileLayout !== null;
      state.tileDrag = null;
      state.tileLayout = null;
      activeDragCancel = null;
      if (was && !stopped) emit();
    };
    const moveTo = (group, beforeIndex, after) => {
      const layout = state.tileLayout.map(g => ({ group: g.group, indices: g.indices.filter(i => i !== index) }));
      const g = layout.find(x => x.group === group);
      if (!g) return;
      if (beforeIndex === null) g.indices.push(index);
      else { const at = g.indices.indexOf(beforeIndex); g.indices.splice(after ? at + 1 : at, 0, index); }
      state.tileLayout = layout;
      emit();
    };
    const flat = () => [].concat(...state.tileLayout.map(g => g.indices));
    const groupOf = i => { const g = state.tileLayout.find(x => x.indices.includes(i)); return g ? g.group : null; };
    const onMove = ev => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      /* moved before the hold armed: that was a swipe, not a drag — let it go,
         and swallow the tap that would otherwise open the tile editor */
      if (!armed) { if (Math.hypot(dx, dy) > 8) { tileDragged.add(index); setTimeout(() => { tileDragged.delete(index); }, 400); done(); } return; }
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) { moved = true; tileDragged.add(index); state.tileDrag = index; state.tileLayout = tileLayout(); tile.style.pointerEvents = 'none'; emit(); }
      tile.style.transform = `translate(${dx}px, ${dy}px)`;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const target = under && under.closest ? under.closest('.vs-grid > .vs-tile') : null;
      if (target && target !== tile && target.dataset) {
        const ti = Number(target.dataset.index);
        const order = flat();
        if (!order.includes(ti)) return;
        moveTo(groupOf(ti), ti, order.indexOf(ti) > order.indexOf(index));
        sx = ev.clientX; sy = ev.clientY; tile.style.transform = '';
        return;
      }
      /* an empty stretch of another group's grid: append there */
      const grid = under && under.closest ? under.closest('.vs-grid') : null;
      const group = grid && grid.dataset ? grid.dataset.group : null;
      if (group && group !== groupOf(index)) { moveTo(group, null); sx = ev.clientX; sy = ev.clientY; tile.style.transform = ''; }
    };
    const onUp = async ev => {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== id) return;
      const wasMoved = moved;
      const layout = state.tileLayout;
      done();
      if (!wasMoved || !layout) return;
      const tiles = T.resolveTiles(settings());
      const next = [];
      for (const g of layout) for (const i of g.indices) { const t = tiles[i]; if (t) next.push(Object.assign({}, t, { group: g.group })); }
      if (next.length === tiles.length) await saveTiles(next);
      else plugin.refreshViews();
      setTimeout(() => { tileDragged.delete(index); }, 0);
    };
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onUp, true);
    if (touch) document.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    activeDragCancel = done;
  }

  function tileMenu(e, t, index) {
    if (typeof Menu !== 'function') return;
    const menu = new Menu();
    const all = () => T.resolveTiles(settings()).slice();
    menu.addItem(i => i.setTitle('Open in new tab').setIcon('external-link').onClick(() => A.runTile(app, settings(), t, 'tab')));
    menu.addItem(i => i.setTitle('Edit').setIcon('pencil').onClick(() => new TileModal(app, t, nt => { const a = all(); a[index] = nt; saveTiles(a); }).open()));
    menu.addItem(i => i.setTitle('Move earlier').setIcon('arrow-up').onClick(() => { const a = all(); if (index > 0) { [a[index - 1], a[index]] = [a[index], a[index - 1]]; saveTiles(a); } }));
    menu.addItem(i => i.setTitle('Move later').setIcon('arrow-down').onClick(() => { const a = all(); if (index < a.length - 1) { [a[index + 1], a[index]] = [a[index], a[index + 1]]; saveTiles(a); } }));
    menu.addItem(i => i.setTitle('Remove').setIcon('trash-2').onClick(() => { const a = all(); a.splice(index, 1); saveTiles(a); }));
    if (menu.showAtMouseEvent) menu.showAtMouseEvent(e); else if (menu.showAtPosition) menu.showAtPosition({ x: e.clientX, y: e.clientY });
  }

  async function saveTiles(tiles) {
    settings().tiles = tiles.map(T.normalizeTile);
    try { await plugin.saveSettings(); } catch (e) { console.error('vista tiles', e); new Notice('Vista: could not save the tiles.'); }
    plugin.refreshViews();
  }

  async function toggleGroup(g) {
    const c = new Set(settings().collapsed || []);
    if (c.has(g)) c.delete(g); else c.add(g);
    settings().collapsed = [...c];
    try { await plugin.saveSettings(); } catch (e) { console.error('vista collapse', e); }
    renderTiles();
  }

  /* ---- tasks due today and overdue --------------------------------------- */

  function renderTasks() { emit(); }

  function openTaskDashboard() {
    if (!A.resolveNote(app, 'Task Dashboard')) new Notice('Vista: no "Task Dashboard" note to open.');
    else A.openNote(app, settings(), 'Task Dashboard');
  }

  async function openTask(item, e) {
    const file = app.vault.getFileByPath(item.path);
    if (!file) return;
    const leaf = app.workspace.getLeaf(e && (e.metaKey || e.ctrlKey) ? 'tab' : A.openMode(settings()));
    await leaf.openFile(file, { eState: { line: item.line } });
  }

  async function tickTask(item) {
    state.hidden.add(item.path + ':' + item.raw);
    renderTasks();
    try {
      /* A result object, not a boolean: a refused tick (a 🔁 task with no
         Tasks API, a changed line, a gone note) says why, and must put the row
         back rather than report "Done." */
      const r = await TK.toggleTask(app, item);
      if (!r.ok) { state.hidden.delete(item.path + ':' + item.raw); renderTasks(); new Notice(taskRefusedNotice(r)); return; }
      new Notice(TK.tasksApi(app) ? 'Done (through Tasks).' : 'Done.');
    } catch (e) { console.error('vista task', e); state.hidden.delete(item.path + ':' + item.raw); renderTasks(); new Notice('Vista: could not update that task.'); }
  }

  /* ---- reminders, from Rhythm -------------------------------------------- */

  /* Everything due, topped up with what is next. Reading, ticking and
     snoozing all go through Rhythm's api (src/rhythm-api.js) — Vista never
     opens the reminders note. */
  function renderNudge() { emit(); }

  /* Tapping a reminder opens what the line actually says, and the few things
     worth doing about it from here. Every write still goes through Rhythm. */
  function openReminder(item) {
    new ReminderModal(app, item, {
      today: D.todayISO(),
      note: state.nudge && state.nudge.path,
      canSnooze: RA.canSnooze(RA.getRhythmApi(app)),
      onDone: () => tickNudge(item),
      onSnooze: days => snoozeNudge(item, days),
      onOpenNote: () => openNudge(item),
      onOpenReminders: () => A.runCommand(app, 'rhythm:open-reminders'),
    }).open();
  }

  async function snoozeNudge(item, days) {
    try {
      const res = await RA.snoozeReminder(RA.getRhythmApi(app), item, days, D.todayISO());
      /* A refusal says why ('changed' is not "gone"), and the card re-reads
         so a row that moved under us shows where it is now. */
      if (!res.ok) { new Notice(NU.snoozeRefusedNotice(res)); scheduleNudge(400); return; }
      new Notice(days === 1 ? 'Snoozed to tomorrow.' : `Snoozed ${days} days.`);
    } catch (e) {
      console.error('vista nudge snooze', e);
      new Notice('Vista: could not snooze that reminder.');
      return;
    }
    scheduleNudge(400);
  }

  /* Opening the note is navigation, not a read: the path is the one Rhythm
     gave, and the workspace opens the file at the reminder's line. */
  async function openNudge(item, e) {
    const file = state.nudge && state.nudge.path ? app.vault.getFileByPath(state.nudge.path) : null;
    if (!file) { A.runCommand(app, 'rhythm:open-reminders'); return; }
    const leaf = app.workspace.getLeaf(e && (e.metaKey || e.ctrlKey) ? 'tab' : A.openMode(settings()));
    await leaf.openFile(file, { eState: { line: item.line } });
  }

  /* The row goes as soon as it is tapped; it comes back if the write fails —
     and the note it comes back with says WHY, rather than always guessing
     the line went missing (a repeat Rhythm can't roll forward is left open
     on purpose, not lost). */
  async function tickNudge(item) {
    const key = 'nudge:' + NU.keyOf(item);
    state.hidden.add(key);
    renderNudge();
    try {
      const res = await RA.tickReminder(RA.getRhythmApi(app), item, D.todayISO());
      if (!res.ok) { state.hidden.delete(key); renderNudge(); new Notice(NU.tickRefusedNotice(res)); scheduleNudge(400); return; }
      new Notice('Done (through Rhythm).');
    } catch (e) {
      console.error('vista nudge tick', e);
      state.hidden.delete(key); renderNudge();
      new Notice('Vista: could not tick that reminder.');
      return;
    }
    scheduleNudge(400);
  }

  /* Is the Reminders card on the page? It is hidden while Rhythm is absent
     and while Rhythm has no reminders note; "unavailable" is a card with a
     message (Rhythm installed but off, or too old). Nothing is shown until
     the first answer is in. */
  const nudgeShown = () => settings().showNudge !== false && !!state.nudge && state.nudge.available !== false;

  async function gatherNudge(force) {
    if (stopped) return;
    /* A notification that lands while a read is in flight is not dropped: it
       is queued and the read goes round again. */
    if (state.nudgeBusy) { if (force) state.nudgeQueued = true; return; }
    if (!force && state.nudge) return;
    state.nudgeBusy = true;
    const before = nudgeShown(), epoch = rhythmEpoch;
    let again = false;
    try {
      const st = RA.rhythmStatus(app);
      let value;
      if (st.kind === 'ready') value = await RA.loadReminders(st.api, D.todayISO(), NUDGE_LIMIT);
      else if (st.kind === 'absent') value = { available: false, path: '', rows: [], counts: null, more: 0 };
      else value = { unavailable: st.kind, error: rhythmUnavailableText(st.kind, 'reminders'), path: '', rows: [], counts: null, more: 0 };
      /* The instance changed while we were reading: this came from the old one. */
      if (epoch !== rhythmEpoch) { again = true; return; }
      state.nudge = value;
    } catch (e) {
      console.error('vista nudge', e);
      if (epoch !== rhythmEpoch) again = true;
      else state.nudge = { error: 'Could not read the reminders from Rhythm. See the console.', rows: [], counts: null, more: 0 };
    } finally {
      state.nudgeBusy = false;
      if (state.nudgeQueued) { state.nudgeQueued = false; again = true; }
      if (!stopped) {
        /* Before the first paint there is nothing to redraw: renderAll follows. */
        if (uiReady) { if (before !== nudgeShown()) renderCols(); else if (nudgeShown()) renderNudge(); }
        if (again) gatherNudge(true);
      }
    }
  }

  function scheduleNudge(ms) {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => {
      nudgeTimer = null;
      if (stopped || settings().showNudge === false) return;
      state.hidden = new Set([...state.hidden].filter(k => k.slice(0, 6) !== 'nudge:'));
      gatherNudge(true);
    }, ms || 800);
  }

  /* ---- next gym session --------------------------------------------------- */

  function renderGym() { emit(); }

  /* ---- budget, from the Budget plugin's files --------------------------- */

  function renderBudget() { emit(); }

  /* The Budget plugin builds a NEW api object each time it is reloaded,
     switched off and on, or updated; a subscription made to the old one never
     hears the new one, and a figure read through the old one is not the new
     one's. Called on every gather and on the slow tick: when the instance has
     changed, drop the old subscription, take the new one, and forget the
     figure (the card shows "…" until it is re-read). Returns whether it
     changed, so the caller knows to read again. */
  function syncBudgetApi() {
    const { changed, api } = BG.budgetApiChanged(app, subscribedApi);
    if (!changed) return false;
    if (typeof unsubscribeBudgetApi === 'function') { try { unsubscribeBudgetApi(); } catch (e) { /* old instance gone */ } }
    unsubscribeBudgetApi = null; subscribedApi = api;
    budgetEpoch++;
    plugin._budgetCache = null;
    state.budget = null;   // '…' until re-read: the old instance's figure must not stay on screen
    if (api && typeof api.onChange === 'function') {
      try { unsubscribeBudgetApi = api.onChange(() => { if (!stopped && settings().showBudget !== false) gatherBudget(true); }); }
      catch (e) { console.error('vista budget: onChange', e); }
    }
    return true;
  }

  async function gatherBudget(force) {
    if (stopped) return;
    const changed = syncBudgetApi();
    if (changed) force = true;
    /* A notification (or a changed instance) that lands while a read is in
       flight is not dropped: it is queued and the read goes round again. */
    if (state.budgetBusy) { if (force) state.budgetQueued = true; return; }
    const cached = plugin._budgetCache;
    if (!force && BG.budgetCacheUsable(cached, app, Date.now(), STATS_FRESH_MS)) { state.budget = cached.value; renderBudget(); return; }
    state.budgetBusy = true;
    const api = BG.budgetAppStatus(app).api, epoch = budgetEpoch;
    renderBudget();
    let again = false;
    try {
      let value = await BG.currentBudget(app, settings().budgetFolder);
      /* The instance changed while we were reading: this value came from the
         old one. Discard it and read again. */
      if (epoch !== budgetEpoch) { again = true; return; }
      /* The Budget plugin is running but has no budget set up (its api answered
         null), and Vista has no folder of its own to fall back on: say so,
         rather than let the empty reader print a "nothing budgeted" card. */
      if (api && value && value.source === 'vista' && !BG.budgetAvailable(app, settings().budgetFolder)) {
        value = { source: 'budget-app', unavailable: 'unset', error: 'Budget has no budget set up yet. Open Budget to start one.' };
      }
      state.budget = value;
      plugin._budgetCache = { value, at: Date.now(), api };
    } catch (e) {
      console.error('vista budget', e);
      if (epoch !== budgetEpoch) again = true;
      else state.budget = { error: 'Could not read the budget files. See the console.' };
    } finally {
      state.budgetBusy = false;
      if (state.budgetQueued) { state.budgetQueued = false; again = true; }
      if (!stopped) { renderBudget(); if (again) gatherBudget(true); }
    }
  }

  function scheduleBudget() {
    if (budgetTimer) clearTimeout(budgetTimer);
    budgetTimer = setTimeout(() => { budgetTimer = null; if (!stopped && settings().showBudget !== false) gatherBudget(true); }, 3000);
  }

  /* ---- today, from Rhythm ----------------------------------------------- */

  /* Rhythm's api answers asynchronously, so two reads can overlap: only the
     newest may land, or an older one finishing last would put an earlier
     state back on the card. Not installed: no card (available false).
     Installed but unable to answer: a card that says so (`unavailable`). */
  async function rhythmToday() {
    const seq = ++rhythmSeq;
    const st = RA.rhythmStatus(app);
    let t;
    if (st.kind === 'ready') {
      try { t = await RH.todayFromRhythm(st.api, D.todayISO()); }
      catch (e) { console.error('vista rhythm', e); t = { available: false, focus: [] }; }
    } else if (st.kind === 'absent') t = { available: false, focus: [] };
    else t = { available: false, unavailable: st.kind, focus: [] };
    if (seq !== rhythmSeq || stopped) return state.rhythm;
    state.rhythm = t;
    return t;
  }

  /* Is the Today card on the page? */
  const rhythmShown = () => settings().showRhythm !== false && !!state.rhythm && (!!state.rhythm.available || !!state.rhythm.unavailable);

  /* Re-read, then redraw: the whole column set if the card has just appeared
     or vanished (a first practice written, Rhythm switched off), else just the
     card. Entries for ticks whose write had already landed when the read began
     are dropped afterwards — the read now includes them. */
  async function refreshRhythm() {
    const before = rhythmShown();
    const settled = settledPending(state.rhythmPending);
    await rhythmToday();
    if (stopped) return;
    dropSettled(state.rhythmPending, settled);
    if (before !== rhythmShown()) renderCols(); else renderRhythm();
  }

  function renderRhythm() { emit(); }

  /* `row` is the focus row as Rhythm gave it; its `ref` goes straight back
     and Rhythm re-checks it before it writes. */
  async function tickRhythm(row, on) {
    const name = row.name;
    const entry = { on, settled: false };
    state.rhythmPending.set(name, entry);
    renderRhythm();
    const undo = () => { if (state.rhythmPending.get(name) === entry) state.rhythmPending.delete(name); renderRhythm(); };
    try {
      const res = await RH.tickPractice(RA.getRhythmApi(app), row, on);
      if (!res.ok) {
        new Notice(rhythmRefusedNotice(res));
        undo();
        /* 'changed': the row is stale, show what Rhythm has now. */
        if (res.reason === 'changed' || res.reason === 'bad-ref' || res.reason === 'done-that-day') scheduleRhythm();
        return;
      }
    } catch (e) {
      console.error('vista tick', e);
      new Notice('Vista: could not write that tick to the Rhythm log.');
      undo();
      return;
    }
    entry.settled = true;
    /* Rhythm tells us when it has written (api.onChange); this read is the
       one that drops the settled overlay even if that notice came first. */
    if (rhythmTimer) clearTimeout(rhythmTimer);
    rhythmTimer = setTimeout(() => { rhythmTimer = null; if (!stopped) refreshRhythm(); }, 900);
  }

  function scheduleRhythm() {
    if (rhythmTimer) return;
    rhythmTimer = setTimeout(() => { rhythmTimer = null; if (!stopped) refreshRhythm(); }, 700);
  }

  /* ---- Rhythm told us something changed (api.onChange) ------------------- */

  /* Reminders, practices or events moved: by Rhythm, by hand, or by sync.
     Rhythm debounces; Vista just re-reads what is on screen. */
  function onRhythmChange() {
    if (stopped) return;
    scheduleRhythm();
    if (settings().showNudge !== false) scheduleNudge(300);
    refreshCalEvents();
  }

  /* The Rhythm plugin may have been reloaded, switched off or on, or
     installed since the last look. When the instance (or the kind of
     nothing there is) changed: forget everything read through the old one,
     read again, redraw. Returns whether it changed. */
  function syncRhythm() {
    if (!rhythmLink.sync()) return false;
    rhythmEpoch++; rhythmSeq++;
    state.rhythm = null; state.rhythmPending.clear();
    state.nudge = null;
    state.hidden = new Set([...state.hidden].filter(k => k.slice(0, 6) !== 'nudge:'));
    state.calEvents.clear(); calReq.clear();
    return true;
  }

  function onRhythmSwapped() {
    rhythmToday().then(() => { if (!stopped) renderCols(); });
    gatherNudge(true);
    if (state.calOpen) renderCalendar();
  }

  /* ---- recent + stats --------------------------------------------------- */

  function recentFiles() {
    const n = Math.max(1, settings().recentCount || 6);
    const out = [];
    const seen = new Set();
    let last = [];
    try { last = app.workspace.getLastOpenFiles ? app.workspace.getLastOpenFiles() : []; } catch (e) { last = []; }
    for (const p of last) {
      const f = app.vault.getFileByPath(p);
      if (f && !seen.has(p)) { seen.add(p); out.push(f); }
      if (out.length >= n) return out;
    }
    const byMtime = app.vault.getFiles().filter(f => f.extension === 'md' && !seen.has(f.path)).sort((a, b) => (b.stat.mtime || 0) - (a.stat.mtime || 0));
    for (const f of byMtime) { out.push(f); if (out.length >= n) break; }
    return out;
  }

  /* Which cards are on the page, in order. Rhythm is read asynchronously, so
     the cards are decided from what has been read. The first reads are
     started here if nothing has started them (start() normally has, and waits
     briefly for them, so the cards are there on first paint); when one lands
     the columns are decided again. */
  function renderCols() {
    const s = settings();
    if (state.rhythm === null && !rhythmKicked && s.showRhythm !== false) {
      rhythmKicked = true;
      rhythmToday().then(() => { if (!stopped) renderCols(); });
    }
    if (state.nudge === null && !state.nudgeBusy && s.showNudge !== false) gatherNudge(false);
    const showGym = s.showGym !== false && !!app.vault.getFolderByPath((s.gymFolder || 'Gym').replace(/^\/+|\/+$/g, '') + '/Plans');
    const show = { budget: showBudgetCard(app, s), rhythm: rhythmShown(), tasks: s.showTasks !== false, nudge: nudgeShown(), gym: showGym, recent: s.showRecent !== false, stats: s.showStats !== false };
    state.cols = widgetOrder().filter(k => show[k]);
    emit();
    if (show.budget) gatherBudget(false);
    if (show.nudge) gatherNudge(false);
  }

  function renderRecent() { emit(); }

  function renderStats() { emit(); }

  function showOrphans() {
    const st = state.stats;
    if (st) new ListModal(app, 'Notes with no links in or out', st.orphans, p => A.openNote(app, settings(), p)).open();
  }
  function showUnresolved() {
    const st = state.stats;
    if (st) new ListModal(app, 'Links that point nowhere yet', st.unresolved, null).open();
  }

  const tick = () => new Promise(r => setTimeout(r, 0));

  async function gatherStats(force) {
    if (state.statsBusy) return;
    const cached = plugin._statsCache;
    if (!force && cached && Date.now() - cached.at < STATS_FRESH_MS) {
      state.stats = cached.stats;
      if (plugin._sideCache) { state.tasks = plugin._sideCache.tasks; state.gym = plugin._sideCache.gym; }
      renderStats();
      return;
    }
    state.statsBusy = true;
    renderStats();
    try {
      const files = app.vault.getFiles();
      const cache = plugin._textCache || (plugin._textCache = new Map());
      const texts = new Map();
      const md = files.filter(f => f.extension === 'md');
      for (let i = 0; i < md.length; i++) {
        const f = md[i];
        const mtime = f.stat ? f.stat.mtime : 0;
        const c = cache.get(f.path);
        if (c && c.mtime === mtime) texts.set(f.path, c.text);
        else { const text = await app.vault.cachedRead(f); cache.set(f.path, { mtime, text }); texts.set(f.path, text); }
        if (i % 40 === 39) await tick();
        if (stopped) return;
      }
      for (const k of [...cache.keys()]) if (!texts.has(k)) cache.delete(k);
      const tagCounts = {};
      for (const f of md) {
        let fc = null;
        try { fc = app.metadataCache.getFileCache(f); } catch (e) { fc = null; }
        if (!fc) continue;
        let tags = [];
        try { tags = typeof obsidian.getAllTags === 'function' ? (obsidian.getAllTags(fc) || []) : []; } catch (e) { tags = []; }
        for (const t of tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
      }
      const stats = computeStats({
        files: files.map(f => ({ path: f.path, extension: f.extension, ctime: f.stat ? f.stat.ctime : 0, mtime: f.stat ? f.stat.mtime : 0, size: f.stat ? f.stat.size : 0 })),
        resolvedLinks: app.metadataCache.resolvedLinks || {},
        unresolvedLinks: app.metadataCache.unresolvedLinks || {},
        tagCounts, texts, now: Date.now(), journalFolder: settings().journalFolder,
      });
      state.stats = stats;
      plugin._statsCache = { stats, at: Date.now() };
      /* A reminder is one task line, and the Reminders card is already
         showing it — two cards saying the same thing is worse than either. */
      const notePath = settings().showNudge !== false ? RA.reminderNotePath(RA.getRhythmApi(app)) : '';
      const owned = notePath ? new Set([notePath]) : null;
      state.tasks = TK.scanTasks(texts, D.todayISO(), settings().tasksGlobalFilter, owned);
      state.hidden = new Set();
      state.gym = GY.gymFromTexts(texts, settings().gymFolder, D.todayISO());
      plugin._sideCache = { tasks: state.tasks, gym: state.gym, at: Date.now() };
      if (!stopped) { renderTasks(); renderGym(); }
    } catch (e) {
      console.error('vista stats', e);
    } finally {
      state.statsBusy = false;
      if (!stopped) renderStats();
    }
  }

  function scheduleStats() {
    if (statsTimer) clearTimeout(statsTimer);
    statsTimer = setTimeout(() => { statsTimer = null; if (!stopped) gatherStats(true); }, 4000);
  }

  /* ---- background + effects --------------------------------------------- */

  function refreshPhotos() {
    state.photos = B.listPhotos(app.vault.getFiles().map(f => f.path), settings().photoFolder);
  }

  function choosePhoto() {
    const s = settings();
    const seed = s.photoMode === 'open' ? sessionSeed : D.todayISO();
    return B.pickPhoto(state.photos, s.photoMode, s.photo, seed);
  }

  function applyBackground(photoPath) {
    const s = settings();
    state.plain = s.background === 'none';
    const dim = Math.max(0, Math.min(0.85, Number(s.dim) || 0));
    state.dimTop = Math.max(0, dim);
    state.dimBot = Math.min(0.92, dim * 1.35 + 0.08);
    const blur = Math.max(0, Math.min(30, Number(s.blur) || 0));
    if (s.background === 'none') { setLayer(null, null); state.photo = null; setPhotoLabel(''); return; }
    if (s.background === 'gradient') { setLayer(null, B.gradientLayers(s.gradient)); state.photo = null; setPhotoLabel(''); return; }
    refreshPhotos();
    const path = photoPath || choosePhoto();
    if (!path) {
      setLayer(null, B.gradientLayers(s.gradient));
      state.photo = null;
      setPhotoLabel(`No photos in “${s.photoFolder}” — showing a gradient`);
      return;
    }
    state.photo = path;
    const file = app.vault.getFileByPath(path);
    let url = '';
    try { url = file ? app.vault.getResourcePath(file) : ''; } catch (e) { url = ''; }
    if (!url) { setLayer(null, B.gradientLayers(s.gradient)); return; }
    setPhotoLabel(B.photoTitle(path));
    const img = new Image();
    img.onload = () => { if (!stopped && state.photo === path) setLayer(url, null, blur); };
    img.onerror = () => { if (!stopped) setLayer(null, B.gradientLayers(s.gradient)); };
    img.src = url;
  }

  /* gradient is { image, color } from B.gradientLayers(), or null. The two
     go on separate style properties — a gradient preset's radials are
     transparent at the edges and need backgroundColor showing through
     there; joining them into one background-image string put a bare colour
     at the top level of that comma list, which CSS treats as invalid and
     drops the WHOLE property (5 of 6 presets only ever painted Ocean, the
     one preset with no transparent gaps to fill). The two layers cross-fade:
     the next one is filled and brought to the front. */
  function setLayer(url, gradient, blur) {
    const next = (state.bgFront + 1) % 2;
    const layers = state.bgLayers.slice();
    layers[next] = {
      image: url ? `url("${url}")` : (gradient ? gradient.image : ''),
      color: url || !gradient ? '' : (gradient.color || ''),
      filter: blur ? `blur(${blur}px)` : '',
    };
    state.bgLayers = layers;
    state.bgFront = next;
    emit();
  }

  function setPhotoLabel(text) { state.photoLabel = text; emit(); }

  function effectOpts() {
    const s = settings();
    return { type: s.effect || 'auto', intensity: Math.max(0, Math.min(1.5, Number(s.intensity) || 0)), reduced, mobile: isMobile, hour: new Date().getHours(), leafPalette: s.leafPalette };
  }

  function applyEffect() {
    const o = effectOpts();
    if (fx) { fx.setLeafPalette(o.leafPalette); fx.setIntensity(o.intensity); fx.setType(o.type, o.hour); }
    else if (refs.canvas) fx = E.startEffect(refs.canvas, o);
  }

  function renderFoot() {
    state.photoLabel = state.photo ? B.photoTitle(state.photo) : '';
    emit();
  }

  function effectMenu(e) {
    if (typeof Menu !== 'function') { ctl.cycleEffect(); return; }
    const menu = new Menu();
    for (const t of E.TYPES) {
      menu.addItem(i => {
        i.setTitle(t.name).setIcon(t.icon).onClick(async () => { settings().effect = t.id; try { await plugin.saveSettings(); } catch (err) { console.error(err); } applyEffect(); });
        if (i.setChecked && settings().effect === t.id) i.setChecked(true);
      });
    }
    /* The colours only mean something while leaves are falling. */
    if (settings().effect === 'leaves') {
      if (menu.addSeparator) menu.addSeparator();
      for (const pal of E.LEAF_PALETTES) {
        menu.addItem(i => {
          i.setTitle(pal.name).setIcon(pal.id === 'summer' ? 'sun' : 'leaf').onClick(async () => { settings().leafPalette = pal.id; try { await plugin.saveSettings(); } catch (err) { console.error(err); } applyEffect(); });
          if (i.setChecked && E.leafPalette(settings().leafPalette) === pal.id) i.setChecked(true);
        });
      }
    }
    if (menu.showAtMouseEvent) menu.showAtMouseEvent(e); else if (menu.showAtPosition) menu.showAtPosition({ x: e.clientX, y: e.clientY });
  }

  function openSettings() {
    try {
      if (app.setting && app.setting.open) { app.setting.open(); if (app.setting.openTabById) app.setting.openTabById('vista'); return; }
    } catch (e) { /* fall through */ }
    new Notice('Vista: open Settings → Community plugins → Vista.');
  }

  /* ---- lifecycle -------------------------------------------------------- */

  function renderAll() {
    renderHeader();
    renderTiles();
    renderCols();
    renderFoot();
    applyBackground();
    applyEffect();
    gatherStats(false);
    loadWeather(false);
  }

  /* renderHeader() runs every 15s, but everything else on the page is drawn
     once and left — Rhythm, Tasks, Gym, Reminders, Budget and the calendar's
     "today" all freeze at whatever day it was when they were last rendered.
     Left open across midnight, every one of those reads as yesterday: a
     rhythm tick would even write into TODAY's log for a practice that was
     only ever yesterday's plan. Re-gathering each card's data (not just
     re-rendering the stale state) is what makes them today's again. */
  function onDateChanged() {
    state.rhythmPending.clear();
    rhythmToday().then(() => { if (!stopped) renderCols(); });
    gatherStats(true);
    gatherNudge(true);
    state.calEvents.clear(); calReq.clear();
    gatherBudget(true);
    if (state.calOpen) { state.calMonth = D.todayISO(); renderCalendar(); }
    loadWeather(false);
  }

  function checkDateRollover() {
    const today = D.todayISO();
    if (today === lastRenderDay) return;
    lastRenderDay = today;
    onDateChanged();
  }

  /* Resuming from the background: the 15s tick did not run while we were
     away, so the clock would otherwise show the time we left. */
  function onVisible() { if (!stopped && document.visibilityState === 'visible') { renderHeader(); checkDateRollover(); } }

  /* What the React screen (src/ui/App.jsx) reads and calls. */
  const ui = {
    subscribe, snapshot, state, refs, settings, app, plugin, isMobile, reduced,
    vaultName, currentWeather, weatherPlace, calendarMarks, allRows, widgetSize, widgetOrder, recentFiles, hiddenItems,
    WIDGET_NAME, WIDGET_FLAG, budgetHeadline, overlayPending, rhythmUnavailableText, dayTapAction,
    toggleCalendar, shiftCalendar, openDay, toggleWeather, loadWeather, openMoreWeather,
    setQuery, onSearchKey, showResults, select, openRow, capture,
    setEditing, setFlag, setGroupHidden, widgetMenu, startDrag,
    addTile, tileClick, removeTile, startTileDrag, tileMenu, toggleGroup,
    tickTask, openTask, openTaskDashboard,
    tickNudge, openReminder, tickRhythm, gatherStats, showOrphans, showUnresolved,
    runCommand: id => A.runCommand(app, id),
    openRecent: (f, e) => A.openFile(app, settings(), f, e && (e.metaKey || e.ctrlKey) ? 'tab' : undefined),
    effectMenu, openSettings,
    nextPhoto: () => ctl.nextPhoto(),
    setCanvas(node) { refs.canvas = node; },
  };

  const ctl = {
    state,
    ui,
    async start() {
      buildShell();
      buildIndex();
      /* Take the Rhythm api (and its onChange) before the first read, so the
         first read and the subscription are on the same instance. */
      syncRhythm();
      /* Rhythm decides whether the Today and Reminders cards exist, and asking
         it is async: give both a short head start so they are on the first
         paint instead of popping in (and shifting the others) a moment later.
         If the reads are slow the page draws without them and the columns are
         redrawn when they land (renderCols' own kick covers that). */
      if (settings().showRhythm !== false || settings().showNudge !== false) {
        rhythmKicked = true;
        let painted = false, cap = null;
        const reads = [];
        if (settings().showRhythm !== false) reads.push(rhythmToday().then(() => { if (painted && !stopped) renderCols(); }));
        if (settings().showNudge !== false) reads.push(gatherNudge(true));
        await Promise.race([Promise.all(reads), new Promise(r => { cap = setTimeout(r, 600); })]);
        clearTimeout(cap);
        painted = true;
        if (stopped) return;
      }
      renderAll();
      uiReady = true;
      /* A new, deleted or renamed file can change the search index. (Planner
         notes are Rhythm's: it tells us through api.onChange.) */
      const onVault = () => { state.entries = []; scheduleStats(); };
      if (view.registerEvent) {
        view.registerEvent(app.vault.on('create', onVault));
        view.registerEvent(app.vault.on('delete', onVault));
        view.registerEvent(app.vault.on('rename', onVault));
        view.registerEvent(app.vault.on('modify', file => {
          scheduleStats();
          if (!file || !file.path) return;
          if (file.path.startsWith((settings().budgetFolder || '') + '/')) scheduleBudget();
        }));
        if (app.metadataCache && app.metadataCache.on) view.registerEvent(app.metadataCache.on('changed', () => {
          /* A note's aliases may have changed: the search index holds them, so
             mark it dirty. It is rebuilt on the next search, not on every
             keystroke of an edit elsewhere. */
          state.entries = [];
        }));
        if (app.workspace && app.workspace.on) view.registerEvent(app.workspace.on('file-open', () => { if (!stopped) renderRecent(); }));
        /* Coming back to the app (mobile especially) doesn't always pass
           through the 15s tick before the user sees the page again. */
        if (app.workspace.on) view.registerEvent(app.workspace.on('active-leaf-change', () => { if (!stopped) checkDateRollover(); }));
        /* Obsidian switched between light and dark (or another theme). */
        if (app.workspace.on) view.registerEvent(app.workspace.on('css-change', () => { if (!stopped) syncTheme(); }));
      }
      /* The Budget plugin says when its own data reloaded — independent of
         Vista's budgetFolder setting, which the modify watcher above relies on.
         syncBudgetApi() subscribes, and re-subscribes if the plugin is reloaded. */
      syncBudgetApi();
      if (view.registerInterval) view.registerInterval(window.setInterval(() => {
        if (stopped) return;
        renderHeader(); checkDateRollover();
        /* The Budget plugin may have been reloaded since the last read. */
        if (syncBudgetApi() && settings().showBudget !== false) { renderBudget(); gatherBudget(true); }
        /* ...and so may the Rhythm plugin (reloaded, switched off or on). */
        if (syncRhythm()) onRhythmSwapped();
      }, 15000));
      if (view.registerInterval) view.registerInterval(window.setInterval(() => { if (!stopped) loadWeather(false); }, 10 * 60 * 1000));
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', onVisible);
      }
      if (!isMobile) setTimeout(() => { if (!stopped && refs.searchInput) refs.searchInput.focus(); }, 60);
    },
    stop() {
      stopped = true;
      if (activeDragCancel) { activeDragCancel(); activeDragCancel = null; }
      if (typeof document !== 'undefined' && document.removeEventListener) document.removeEventListener('visibilitychange', onVisible);
      if (fx) { fx.stop(); fx = null; }
      if (searchTimer) clearTimeout(searchTimer);
      if (contentTimer) clearTimeout(contentTimer);
      if (statsTimer) clearTimeout(statsTimer);
      if (rhythmTimer) clearTimeout(rhythmTimer);
      if (budgetTimer) clearTimeout(budgetTimer);
      if (typeof unsubscribeBudgetApi === 'function') { try { unsubscribeBudgetApi(); } catch (e) { /* the Budget plugin may already be gone */ } unsubscribeBudgetApi = null; }
      plugin._budgetCache = budgetCacheAfterStop(plugin._budgetCache);
      if (nudgeTimer) clearTimeout(nudgeTimer);
      rhythmLink.stop();
      if (ro) { ro.disconnect(); ro = null; }
      if (mo) { mo.disconnect(); mo = null; }
      root.removeEventListener('mousedown', onRootMouseDown);
      root.removeEventListener('keydown', onRootKeyDown);
      if (unmountUi) { unmountUi(); unmountUi = null; }
      listeners.clear();
      root.classList.remove('vs-root');
    },
    refresh() { if (stopped) return; renderHeader(); renderTiles(); renderCols(); renderFoot(); applyBackground(); applyEffect(); loadWeather(false); },
    focusSearch() { if (refs.searchInput) { refs.searchInput.focus(); refs.searchInput.select(); } },
    nextPhoto() {
      if (settings().background !== 'photos') return;
      refreshPhotos();
      const next = B.nextPhoto(state.photos, state.photo);
      if (next) applyBackground(next);
    },
    async cycleEffect() {
      const ids = E.TYPES.map(t => t.id);
      const i = ids.indexOf(settings().effect || 'auto');
      settings().effect = ids[(i + 1) % ids.length];
      try { await plugin.saveSettings(); } catch (e) { console.error(e); }
      applyEffect();
      new Notice('Vista: ' + E.TYPES.find(t => t.id === settings().effect).name);
    },
  };
  return ctl;
}

module.exports = {
  mountDashboard, dayTapAction, mergeWidgetOrder, budgetHeadline, budgetCacheAfterStop,
  showBudgetCard, taskRefusedNotice, rhythmRefusedNotice, rhythmUnavailableText, overlayPending, settledPending, dropSettled,
};
