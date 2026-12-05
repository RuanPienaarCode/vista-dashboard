# Vista

A glass dashboard for your Obsidian vault. Search everything, reach what matters in one tap, see the vault's shape at a glance, and do it over a living background of your own photographs with stars, falling leaves, snow, fireflies, rain, dust or a constellation drifting behind the glass.

Desktop and mobile (iOS and Android). Vista reads and writes your notes through Obsidian's Vault API, and talks to other plugins only through their own APIs, only when they are installed and enabled:

- **Budget** (`budget-app`) — asks its `api` for this period's figure. Read-only; it respects that plugin's privacy lock. Vista reads no budget file itself.
- **Rhythm** (`rhythm`) — asks its versioned `api` (apiVersion 1) for reminders, today's practices, events and the week start, and ticks and snoozes through it. Vista opens no planner note itself: Rhythm owns the readers, writers and rules, and re-checks every row before it writes. Without Rhythm (or with a Rhythm that has no api) the Reminders and "Today" cards are hidden or say so; there is no fallback reader.
- **Tasks** — ticks a task through its `apiV1` toggle, so recurring tasks roll over.
- **Omnisearch** — in-text search results.

No vault content leaves your device. The network is used by the optional weather (below), and by links you click: "More on yr.no" in the weather panel and any Web-link tile open your browser.

## What's on it

- **Search** — file names and aliases as you type (Obsidian's own fuzzy matcher), plus in-text hits when [Omnisearch](https://github.com/scambier/obsidian-omnisearch) is installed. `↑` `↓` `↩` to open, `⇧↩` to hand the query to global search, `⌘↩` to open in a new tab.
- **Quick access** — tiles in three groups (Apps, Areas, Important). A tile opens a note, runs a command (any plugin's), opens today's journal note, runs a vault search, or opens a web link in your browser. Add, edit, reorder and remove them from the dashboard (pencil, plus, right-click) or from Settings.
- **Today, from Rhythm** — the practices the [Rhythm](https://github.com/RuanPienaarCode/life-rhythm) plugin would put in front of you today, as answered by Rhythm's own api. Tick them here; Rhythm writes the day's log. Hidden when Rhythm is not installed or has no practices yet; says so when Rhythm is switched off or too old.
- **Budget** — left to spend this period (or how far over), a meter, and the categories that are over: the Budget plugin's own figure, asked of its api. Hidden when the Budget plugin is not installed; says so when it is switched off, too old, locked or has no budget yet.
- **Tasks** — open tasks due today and overdue, in the Tasks plugin's `📅` format. Tick one and it goes through the Tasks plugin's API when installed (so recurring tasks roll over); the text opens the note at that line.
- **Reminders** — what's due, and what's next when nothing is. Reads, ticks and snoozes through Rhythm's api (reminders now live in Rhythm), so a repeating reminder rolls forward correctly. The Add and Open buttons run `rhythm:reminders-add` and `rhythm:open-reminders`. Hidden when Rhythm is not installed or has no reminders note yet.
- **Gym** — the next session from the Gym plugin's plans: the active plan's day for today or the next day that has one, plus parallel plans, and when you last trained.
- **Quick capture** — a one-line box under the search that appends a timestamped bullet under a heading in today's journal note, creating the note from your template if needed.
- **Calendar** — click the date under the greeting: a month with a weekday row, dots on days with a journal note and on Rhythm events (from Rhythm's api), and the week starts where Rhythm's does. Tap a day to open its note.
- **Weather** — current conditions, high/low and rain chance under the clock, from [open-meteo.com](https://open-meteo.com) (free, no account). This is the only network use in the plugin: it sends the place name once to find coordinates, then the coordinates every half hour. Nothing from the vault is sent. Off until you set a place in Settings; clear the place to turn it off again. The panel's "More on yr.no" link opens yr.no in your browser.
- **Recent** — what you last opened, with when it last changed.
- **Vault** — notes, words, open tasks, links, tags, orphans (click to list them), journal streak, notes edited today; attachments, folders, size and unresolved links underneath. Recounted a few seconds after the vault changes; each note's counts are cached by its modified time, so a recount only reads the notes that changed.
- **Background** — a photo from a folder in the vault (a different one each day, a random one per open, or a fixed one), a gradient, or plain theme colours. Darken and blur are sliders. Shuffle from the footer.
- **Effect** — stars (with the odd shooting star), leaves, snow, fireflies, rain, dust and light, constellation, or none. *Auto* picks stars at night and dust by day. Honours *reduce motion* with a single still frame; pauses when the view is hidden; lighter particle counts on phones.

## Photos

Put jpg, png, webp, gif or avif files in the folder named in Settings (default `Dashboard/Backgrounds`). Resize them to about 2500px on the long side first — the vault syncs them and the phone has to decode them.

## Building

```bash
./build.sh          # bundle src/ → main.js, copy src/styles.css → styles.css, run the guard suite
./scripts/deploy.sh # copy the three artifacts into the vault and prove them byte-identical
npm run preview     # build the browser harness; serve the repo root and open /_preview/preview.html
node scripts/shots.mjs [dir]   # screenshots of every look and state under Obsidian's app.css
```

The dashboard is drawn with React 18 and Chakra UI v3. `src/dashboard.js` is the controller (state, reads, timers, what each tap does); `src/ui/App.jsx` draws it, `src/ui/theme.js` holds the glass and plain tones, `src/ui/scope.js` keeps every style rule under the view's `.vs-root`, and `src/ui/mount.jsx` puts it in the view. Chakra runs with no CSS reset and no cascade layers, so Obsidian's own `app.css` stays in charge outside the view. The modals, menus, notices and settings tab are Obsidian's own. The layout follows the pane's width, not the window's. Chakra is imported as ESM only: its CommonJS build is four times the size and carries a regex the iPhone cannot parse. `tests/ios-hazards.test.cjs` checks that the bundle requires nothing but `obsidian`.

`scripts/shots.mjs` borrows `playwright-core` from another project (`PW_FROM`, a package.json whose `node_modules` has it) and needs `_preview/app.css`, which `npm run preview` extracts from Obsidian.

`scripts/deploy.sh` needs to know which vault to install into: set `VISTA_VAULT_PATH`, or write the vault's absolute path on one line in a `.vault-path` file at the repo root (gitignored). It stops with a message if neither is set. The preview uses the same setting only to borrow a few background photos; without it the harness runs on the gradient.

`main.js` and `styles.css` at the root are build output — edit `src/` only. The bundle targets Safari 15, the real engine floor on mobile.

Preview URL parameters: `?photo=<file>` `?effect=leaves` `?bg=gradient|none` `?theme=light` `?mobile=1&narrow=1` `?phone=1` (an iPhone with the classic nav bar) `?floatnav=1` (an iPhone with the floating nav bar). The harness mirrors Obsidian's own leaf structure and loads Obsidian's real `app.css`, so host-cascade bugs show up in it. A "Settings" button in the top-left corner opens the real settings tab.

## Licence

AGPL-3.0-only.
