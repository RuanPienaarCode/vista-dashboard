'use strict';
/* Vista's look as a Chakra system (src/ui/theme.js) and the style scoping
   (src/ui/scope.js). Carries over the 2026-09-27 audit's item 8 (status
   colours are Vista's own and readable) from the old css-status-tokens test,
   now that the tokens are the tones the React screen reads.
   1. every status colour on the screen comes from the tones, never from the
      host's --color-red / --color-green;
   2. contrast (WCAG 4.5:1): the glass inks over Vista's ground, the status
      inks on Obsidian's dark and light surfaces;
   3. the system is fitted to Obsidian: no reset, no @layer, tokens on .vs-app;
   4. every emotion rule is put under .vs-root. */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
require('./_stub.cjs');
require('./_react-env.cjs');
const { TONES, config } = require('../src/ui/theme.js');
const { scopeRules } = require('../src/ui/scope');

const jsx = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'App.jsx'), 'utf8');
const code = jsx.replace(/\/\*[\s\S]*?\*\//g, '');

/* --- 1. status colours ----------------------------------------------------- */
assert.ok(!/--color-(red|green)/.test((jsx + fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'theme.js'), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '')), 'host --color-red/--color-green must not be read at all: they fail 4.5:1 on a light theme and on the dark glass');
const uses = [
  ['late task sub-line', /late \? t\.red : t\.faint/],
  ['gym today', /=== 'Today' \? t\.green : t\.faint/],
  ['tile remove hover', /_hover: \{ background: t\.redFill \}/],
  ['budget over', /color: over \? t\.red : undefined/],
  ['meter over', /h\.over \? t\.redFill : t\.ink/],
  ['over amount', /color=\{t\.red\} fontVariantNumeric/],
  ['overdue pill', /background: late \? t\.lateBg : t\.glass2/],
  ['overdue pill ink', /color=\{late \? t\.lateInk : t\.dim\}/],
];
for (const [name, re] of uses) assert.ok(re.test(code), `${name}: drawn from the tones`);
assert.ok(!/#ffb3ad/i.test(code), 'the overdue pill ink #ffb3ad (1.33:1 on a light surface) only lives in the glass tones');
/* decorative, not status: stay as they were */
assert.ok(code.includes('linear-gradient(90deg, #7cc4ff, #ffcf6b)'), 'the weather bar gradient stays as-is');
assert.ok(code.includes("'#ffb86b'"), 'the calendar event dot stays as-is');

/* --- 2. contrast ------------------------------------------------------------ */
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const parse = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return { c: rgb(c), a: 1 }; const p = m[1].split(',').map(Number); return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
const over = (fg, bg) => { const f = parse(fg), b = parse(bg).c; return f.c.map((v, i) => Math.round(v * f.a + b[i] * (1 - f.a))); };
const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratioRgb = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const ratio = (fg, bg) => ratioRgb(over(fg, bg), parse(bg).c);

const G = TONES.glass;
/* The glass inks over the darkest the veil leaves a photo: Vista's ground. */
for (const k of ['ink', 'dim', 'faint', 'accent', 'red', 'green']) {
  const r = ratio(G[k], G.ground);
  assert.ok(r >= 4.5, `glass ${k} on the ground is ${r.toFixed(2)}:1`);
}
const pill = over(G.lateBg, G.ground);
assert.ok(ratioRgb(rgb(G.lateInk), pill) >= 4.5, 'the overdue pill: its ink on its own fill over the ground');

const DARK_SURFACES = ['#1e1e1e', '#262626', '#2e2e2e', '#363636'];   // Obsidian dark: primary, secondary, hover, active-hover
const LIGHT_SURFACES = ['#ffffff', '#f2f3f5', '#e9e8e4'];             // primary, secondary, a warm hover
for (const [mode, surfaces] of [['glass', DARK_SURFACES], ['plainDark', DARK_SURFACES], ['plainLight', LIGHT_SURFACES]]) {
  for (const k of ['red', 'green', 'lateInk']) for (const bg of surfaces) {
    const r = ratio(TONES[mode][k], bg);
    assert.ok(r >= 4.5, `${mode} ${k} ${TONES[mode][k]} on ${bg} is ${r.toFixed(2)}:1`);
  }
}
assert.deepStrictEqual(Object.keys(TONES.plainLight).sort(), Object.keys(TONES.glass).sort(), 'every look has every tone');
assert.deepStrictEqual(Object.keys(TONES.plainDark).sort(), Object.keys(TONES.glass).sort(), 'every look has every tone');
assert.strictEqual(TONES.plainDark.faint, 'var(--text-muted)', 'plain faint ink is --text-muted (host --text-faint is 2.2-2.9:1 yet carries real content)');
assert.ok(!Object.values(TONES).some(t => /--text-faint/.test(t.faint)), 'nothing maps faint ink to the host --text-faint');
/* negative controls: the host's own light status colours really fail */
assert.ok(ratio('#e93147', '#f2f3f5') < 4.5 && ratio('#08b94e', '#ffffff') < 4.5, 'sanity: the host light --color-red/--color-green fail 4.5:1');
assert.ok(ratio('#ffb3ad', '#f2f3f5') < 2, 'sanity: the glass overdue ink fails on a light surface');

/* --- 3. fitted to Obsidian --------------------------------------------------- */
assert.strictEqual(config.preflight, false, 'no CSS reset');
assert.strictEqual(config.disableLayers, true, 'no @layer (loses to app.css; iOS 15.4+)');
assert.strictEqual(config.cssVarsRoot, '.vs-app', 'tokens on the screen, not :root');
assert.strictEqual(config.conditions.dark, '.dark &, &.dark', 'dark matches the element carrying the class too');

/* --- 4. scoping --------------------------------------------------------------- */
const rule = (props, parent) => ({ type: 'rule', props, parent: parent || null });
let e = rule(['.vsx-abc', '.vsx-abc:hover']); scopeRules(e);
assert.deepStrictEqual(e.props, ['.vs-root .vsx-abc', '.vs-root .vsx-abc:hover']);
e = rule(['.vs-root .vs-app', ':root', 'html']); scopeRules(e);
assert.deepStrictEqual(e.props, ['.vs-root .vs-app', '.vs-root :root', '.vs-root html'], 'already scoped left alone; page rules neutralised');
e = rule(['0%', '100%'], { type: '@keyframes', parent: null }); scopeRules(e);
assert.deepStrictEqual(e.props, ['0%', '100%'], 'keyframe steps left alone');
e = rule(['.vsx-x'], { type: '@media', parent: null }); scopeRules(e);
assert.deepStrictEqual(e.props, ['.vs-root .vsx-x'], 'inside @media still scoped');
console.log('theme OK');
process.exit(0);
