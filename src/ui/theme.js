/* Vista's look as a Chakra UI v3 system: the glass over a photograph, and the
   plain look that follows Obsidian's own theme colours. The values are the
   ones src/styles.css carried as --vs-* custom properties before the move to
   React; nothing about the look changed.

   Three sets of tones, picked by the dashboard (useTones in src/ui/App.jsx):
     glass       white ink in three alpha steps over frosted panels, fixed
                 status inks tuned for dark glass over a darkened photo;
     plainDark   Obsidian's theme variables, the dark-glass status inks
                 (>= 4.5:1 on every Obsidian dark surface);
     plainLight  Obsidian's theme variables, darker status inks: Obsidian's
                 own light --color-red / --color-green are under 4.5:1.
   tests/theme.test.cjs checks every text-on-surface pair that has fixed
   colours for 4.5:1.

   Fitted to Obsidian:
   - preflight: false   no CSS reset: Obsidian owns the page;
   - disableLayers      no @layer: layered rules lose to Obsidian's unlayered
                        app.css whatever their weight (and @layer needs iOS 15.4);
   - cssVarsRoot        the tokens live on the screen's own box (.vs-app),
                        not :root, so nothing leaks into the rest of the app;
   - dark / light       read from a class on .vs-app itself as well as an
                        ancestor, set from Obsidian's theme.

   ESM on purpose: a require() of @chakra-ui/react pulls its whole CommonJS
   build (2.6 MB, and a lookbehind regex the phone can't parse) past
   tree-shaking. */

import { createSystem, defaultConfig, defineConfig } from '@chakra-ui/react';

const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Helvetica Neue', Helvetica, Arial, sans-serif";

const GLASS = {
  ink: '#ffffff',
  dim: 'rgba(255, 255, 255, 0.74)',
  faint: 'rgba(255, 255, 255, 0.5)',
  glass: 'rgba(255, 255, 255, 0.085)',
  glass2: 'rgba(255, 255, 255, 0.14)',
  glass3: 'rgba(255, 255, 255, 0.2)',
  panel: 'rgba(14, 18, 28, 0.62)',
  line: 'rgba(255, 255, 255, 0.16)',
  line2: 'rgba(255, 255, 255, 0.3)',
  shine: 'rgba(255, 255, 255, 0.10)',
  shadow: '0 12px 40px rgba(0, 0, 0, 0.28)',
  accent: '#9fd0ff',
  red: '#ff8a80',
  redFill: '#ff453a',
  green: '#b9f27c',
  lateInk: '#ffb3ad',
  lateBg: 'rgba(255, 122, 112, 0.18)',
  ground: '#0b0f18',
  /* what the other rules said for glass only */
  statBg: 'rgba(255, 255, 255, 0.05)',
  popShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
  resultsShadow: '',
  textShadow: '0 2px 24px rgba(0, 0, 0, 0.35)',
  faintLabelOpacity: 0.8,
  mobileFill: 'rgba(24, 28, 40, 0.5)',
};

const PLAIN = {
  ink: 'var(--text-normal)',
  dim: 'var(--text-muted)',
  /* Faint ink carries real content (footers, section names), and the host's
     --text-faint is 2.2-2.9:1 on its own surfaces. */
  faint: 'var(--text-muted)',
  glass: 'var(--background-secondary)',
  glass2: 'var(--background-modifier-hover)',
  glass3: 'var(--background-modifier-active-hover)',
  panel: 'var(--background-primary)',
  line: 'var(--background-modifier-border)',
  line2: 'var(--background-modifier-border-hover)',
  shine: 'transparent',
  shadow: '0 6px 24px rgba(0, 0, 0, 0.08)',
  accent: 'var(--text-accent)',
  ground: 'var(--background-primary)',
  statBg: 'var(--background-modifier-hover)',
  popShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
  resultsShadow: '0 16px 48px rgba(0, 0, 0, 0.18)',
  textShadow: 'none',
  /* plain already steps down to --text-muted; a further 0.8 alpha is 3.5-3.9:1 */
  faintLabelOpacity: 1,
  mobileFill: 'var(--background-secondary)',
};

const TONES = {
  glass: GLASS,
  plainDark: Object.assign({}, PLAIN, { red: GLASS.red, redFill: GLASS.redFill, green: GLASS.green, lateInk: GLASS.red, lateBg: GLASS.lateBg }),
  plainLight: Object.assign({}, PLAIN, { red: '#c4162a', redFill: '#d1283a', green: '#1a7431', lateInk: '#c4162a', lateBg: GLASS.lateBg }),
};

const config = defineConfig({
  preflight: false,
  disableLayers: true,
  cssVarsRoot: '.vs-app',
  cssVarsPrefix: 'vsx',
  conditions: {
    dark: '.dark &, &.dark',
    light: '.light &, &.light',
  },
  globalCss: {},
  theme: {
    tokens: {
      fonts: { heading: { value: FONT }, body: { value: FONT } },
      radii: { card: { value: '18px' }, panel: { value: '16px' } },
      colors: {
        vista: {
          ink: { value: GLASS.ink }, accent: { value: GLASS.accent }, ground: { value: GLASS.ground },
          red: { value: GLASS.red }, green: { value: GLASS.green }, event: { value: '#ffb86b' },
        },
      },
    },
  },
});

const system = createSystem(defaultConfig, config);

export { system, config, TONES, FONT };
