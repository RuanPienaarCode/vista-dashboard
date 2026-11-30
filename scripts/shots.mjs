/* Screenshots of the dashboard in the preview harness (_preview/), under
   Obsidian's own app.css, in a headless Chromium: the glass look over a photo
   and the plain look in Obsidian's light and dark themes, wide and narrow
   (~520px pane), plus the open states (search, calendar, weather, edit).

     node scripts/shots.mjs [outDir]          (default: _preview/shots)

   Nothing touches a vault. The clock is frozen so two runs compare. Borrows
   playwright-core the way the sibling plugins do: PW_FROM names a package.json
   whose node_modules has it; PW_EXE a Chromium. app.css is _preview/app.css
   (npm run preview extracts it) or APP_CSS. */
import { readFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, extname } from 'node:path';
import { homedir } from 'node:os';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const here = join(root, '_preview');
const out = resolve(process.argv[2] || join(here, 'shots'));
mkdirSync(out, { recursive: true });

const appCss = process.env.APP_CSS || join(here, 'app.css');
if (!existsSync(appCss) || readFileSync(appCss, 'utf8').length < 10000) { console.error(`no usable Obsidian app.css at ${appCss} (set APP_CSS)`); process.exit(1); }
const pwFrom = process.env.PW_FROM || '/Users/Ruan/Herd/React_Laravel_Template/package.json';
const { chromium } = createRequire(pwFrom)('playwright-core');
const PW_CACHE = join(homedir(), 'Library/Caches/ms-playwright');
const shells = existsSync(PW_CACHE) ? readdirSync(PW_CACHE).filter(d => /^chromium_headless_shell-\d+$/.test(d)).sort((a, b) => parseInt(b.split('-')[1], 10) - parseInt(a.split('-')[1], 10)) : [];
const exe = process.env.PW_EXE || (shells.length ? join(PW_CACHE, shells[0], 'chrome-headless-shell-mac-arm64/chrome-headless-shell') : '');

const built = await esbuild.build({
  entryPoints: [join(here, 'entry.js')], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'safari15',
  alias: { obsidian: join(here, 'obsidian-stub.js') }, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error',
});
const files = {
  '/preview.html': readFileSync(join(here, 'preview.html')),
  '/bundle.js': Buffer.from(built.outputFiles[0].text),
  '/app.css': readFileSync(appCss),
  '/vista.css': readFileSync(join(root, 'styles.css')),
};
const photoDir = join(here, 'photos');
const photos = existsSync(photoDir) ? readdirSync(photoDir).filter(f => /\.(jpe?g|png|webp)$/i.test(f)).sort() : [];
files['/photos.json'] = Buffer.from(JSON.stringify(photos));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

const PHOTO = photos.includes('john-towner-alpenglow.jpg') ? 'john-towner-alpenglow.jpg' : photos[0];
const LOOKS = [
  ['glass', `photo=${PHOTO || ''}&effect=none`],
  ['dark', 'bg=none&effect=none'],
  ['light', 'theme=light&effect=none'],
];
const SIZES = [['wide', 1228, 1900, ''], ['narrow', 568, 2600, '.frame{max-width:520px!important}']];
const STATES = [
  ['page', null],
  ['search', async p => { await p.click('.vs-search-input'); await p.keyboard.type('ho'); await p.waitForTimeout(500); }],
  ['calendar', async p => { await p.click('.vs-sub'); await p.waitForTimeout(300); }],
  ['weather', async p => { await p.click('.vs-weather'); await p.waitForTimeout(300); }],
  ['edit', async p => { await p.click('[title^="Edit the page"]'); await p.waitForTimeout(300); }],
];
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;

const browser = await chromium.launch(existsSync(exe) ? { executablePath: exe } : {});
const shots = [];
for (const [look, query] of LOOKS) {
  for (const [size, w, h, css] of SIZES) {
    for (const [state, act] of STATES) {
      const name = `${look}-${size}-${state}`;
      if (only && !only.test(name)) continue;
      if (size === 'narrow' && state === 'edit' && look !== 'glass') continue;
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('dialog', d => d.dismiss());
      await page.clock.install({ time: new Date('2026-11-30T09:41:00') });
      await page.clock.resume();
      await page.route('http://vista.test/**', route => {
        const path = decodeURIComponent(new URL(route.request().url()).pathname);
        const body = files[path] || (path.startsWith('/photos/') && existsSync(join(photoDir, path.slice(8))) ? readFileSync(join(photoDir, path.slice(8))) : null);
        if (!body) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ status: 200, body, contentType: TYPES[extname(path)] || 'application/octet-stream' });
      });
      await page.goto(`http://vista.test/preview.html?${query}`);
      if (css) await page.addStyleTag({ content: css });
      await page.waitForSelector('.vs-card', { timeout: 8000 }).catch(() => errors.push('no card drawn'));
      await page.waitForTimeout(2800);
      /* PROBE='<js expression>' prints what it evaluates to in each page (debugging a difference). */
      if (process.env.PROBE) console.log(name, await page.evaluate(process.env.PROBE));
      const file = join(out, `${name}.png`);
      try {
        if (act) await act(page);
        await page.screenshot({ path: file, timeout: 15000 });
        shots.push(file);
      } catch (e) { errors.push(String(e.message || e).split('\n')[0]); }
      if (errors.length) console.log(`${name}: ${errors.join(' | ')}`);
      await page.close();
    }
  }
}
await browser.close();
console.log(shots.length + ' shots in ' + out);
