'use strict';
/* A browser for the React dashboard under plain node: happy-dom's window as
   the globals, and a require hook that compiles src/ui (JSX and its ESM
   imports) with esbuild as it loads. The rest of src/ is required as it is,
   so a test that patches a module (the reminder popup, the obsidian stub)
   patches the very one the dashboard uses. Require this BEFORE src/dashboard.

   The test DOM is real enough for React; layout and CSS are proved in the
   browser harness (scripts/shots.mjs), not here. */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');
const { Window } = require('happy-dom');

process.env.NODE_ENV = 'production';

const win = new Window({ url: 'http://localhost/', width: 1400, height: 1000 });
for (const key of Object.getOwnPropertyNames(win)) {
  if (key in globalThis) continue;
  try { globalThis[key] = win[key]; } catch (e) { /* read-only */ }
}
globalThis.window = win;
globalThis.document = win.document;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
/* The old fake DOM let the tests .map() and .find() a query result. */
for (const k of ['map', 'find', 'filter', 'some', 'every']) win.NodeList.prototype[k] = function (...a) { return Array.prototype[k].apply(Array.from(this), a); };

/* happy-dom draws nothing: the effects get a context that accepts every call. */
win.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
win.requestAnimationFrame = globalThis.requestAnimationFrame = () => 0;
win.cancelAnimationFrame = globalThis.cancelAnimationFrame = () => {};

const UI = path.join(__dirname, '..', 'src', 'ui') + path.sep;
const compile = (module, filename) => {
  const out = esbuild.transformSync(fs.readFileSync(filename, 'utf8'), {
    loader: filename.endsWith('.jsx') ? 'jsx' : 'js', jsx: 'automatic', format: 'cjs', target: 'es2020',
    define: { 'process.env.NODE_ENV': '"production"' }, sourcefile: filename,
  });
  module._compile(out.code, filename);
};
Module._extensions['.jsx'] = compile;
const plainJs = Module._extensions['.js'];
Module._extensions['.js'] = (module, filename) => (filename.startsWith(UI) ? compile(module, filename) : plainJs(module, filename));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };

/* React watches an input's value setter: go through the prototype so it sees the change. */
function type(input, value) {
  Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
}

module.exports = { win, sleep, flush, type };
