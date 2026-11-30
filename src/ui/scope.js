'use strict';
/* Chakra's styles, kept inside the view. Emotion writes one class per style
   (specificity 0,1,0), which loses to Obsidian's own `button:not(.x)` and
   `input[type='text']` rules (0,1,1). Every rule emotion writes is put under
   `.vs-root ` (0,2,0 and up) so Chakra wins inside the view and touches
   nothing outside it. That includes Chakra's page rules: `html` becomes
   `.vs-root html`, which matches nothing. Rules already under the root and
   keyframe steps are left as they are. The class key `vsx` keeps emotion's
   class names apart from the plugin's own `vs-` names.

   Passing stylisPlugins replaces emotion's default prefixer, so it is put
   back: iOS 15 needs -webkit-backdrop-filter for the glass. */

const createCache = require('@emotion/cache').default;
const { prefixer } = require('stylis');

const ROOT = '.vs-root';
const SKIP = /^\s*\.vs-root\b/;

function scopeRules(element) {
  if (element.type !== 'rule') return;
  for (let p = element.parent; p; p = p.parent) if (p.type === '@keyframes') return;
  element.props = element.props.map(s => (SKIP.test(s) ? s : `${ROOT} ${s}`));
}

function makeCache(container) {
  return createCache({ key: 'vsx', container: container || document.head, stylisPlugins: [scopeRules, prefixer], prepend: false });
}

/* Remove what the cache wrote when the last view closes. */
function dropCache(cache) {
  try { cache.sheet.flush(); } catch (e) { /* already gone */ }
}

module.exports = { makeCache, dropCache, scopeRules, ROOT };
