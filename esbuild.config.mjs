/* The build, as one reproducible Node script (same layout as gym-vault and
   budget-vault). BOTH root main.js and root styles.css are BUILD OUTPUT:
     main.js    <- bundled from src/*.js and src/ui/*.jsx (React 18, Chakra UI v3)
     styles.css <- copied from src/styles.css
   An edit made directly to a root artifact is lost on the next build. */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as esbuild from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const rel = p => join(root, p);

writeFileSync(rel('styles.css'), readFileSync(rel('src/styles.css'), 'utf8'));

/* lodash.mergewith (inside Chakra) probes Node's util module in a try. In
   Obsidian it finds nothing either way; drop the probe so the bundle names no
   Node module (tests/bundle-mobile.test.cjs). */
const noNodeProbe = {
  name: 'no-node-probe',
  setup(b) {
    b.onLoad({ filter: /[\\/]lodash\.mergewith[\\/]index\.js$/ }, args => {
      const src = readFileSync(args.path, 'utf8');
      const out = src.replace("freeModule && freeModule.require && freeModule.require('util').types", 'undefined');
      if (out === src) throw new Error('lodash.mergewith changed: the util probe was not found');
      return { contents: out, loader: 'js' };
    });
  },
};

/* target safari15 = the engine floor this plugin must parse on (Obsidian
   mobile runs the OS WebView; minAppVersion is not the floor). format cjs +
   external obsidian: Obsidian loads main.js as CommonJS and provides the
   `obsidian` module itself. jsx automatic + NODE_ENV production: React's
   production build, no dev warnings, no process.env left in the bundle. */
await esbuild.build({
  entryPoints: [rel('src/main.js')],
  outfile: rel('main.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'safari15',
  external: ['obsidian'],
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [noNodeProbe],
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
});
