/* Puts the React dashboard into the view's root, on Chakra UI v3. The system
   (src/ui/theme.js) has no reset and no cascade layers and keeps its tokens on
   the screen's own box; emotion's rules are scoped under .vs-root
   (src/ui/scope.js). The first render is synchronous (flushSync), so the
   controller (src/dashboard.js) finds its nodes the moment mountApp returns.
   One style cache serves every open dashboard and is removed when the last
   one closes. */
import React, { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { CacheProvider } from '@emotion/react';
import { ChakraProvider } from '@chakra-ui/react';
import { system } from './theme';
import { makeCache, dropCache } from './scope';
import { App } from './App';

let shared = null;
let users = 0;

function Root({ ctl }) {
  useSyncExternalStore(ctl.subscribe, ctl.snapshot);
  return (
    <CacheProvider value={shared}>
      <ChakraProvider value={system}>
        <App ui={ctl} />
      </ChakraProvider>
    </CacheProvider>
  );
}

export function mountApp(el, ctl) {
  if (!shared) shared = makeCache();
  users++;
  const root = createRoot(el);
  flushSync(() => root.render(<Root ctl={ctl} />));
  let done = false;
  return () => {
    if (done) return;
    done = true;
    root.unmount();
    users--;
    if (users <= 0 && shared) { dropCache(shared); shared = null; users = 0; }
  };
}
