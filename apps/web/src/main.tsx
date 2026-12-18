import '@fontsource-variable/geist';
import '@fontsource-variable/inter';
import '@fontsource-variable/newsreader/opsz.css';
import {onlineManager} from '@tanstack/react-query';
import {PersistQueryClientProvider} from '@tanstack/react-query-persist-client';
import {isModuleNotFoundError} from '@tanstack/router-core';
import React from 'react';
import ReactDOM from 'react-dom/client';

import {SecureConnectionRequired} from '@/components/shared/layout/secure-connection-required';
import {preloadSettings} from '@/features/settings/utils/settings-address';
import {CURRENT_ACCOUNT_KEY, currentAccountQuery} from '@/hooks/use-current-account';
import {ThemeProvider} from '@/providers/theme.provider';

import {App} from './app';
import './index.css';
import {queryClient, signOut} from './query-client';
import {router} from './router';
import {HttpError, completePendingLogout, keepRestoredPageForLogout, leavePage} from './utils/api';
import {drawUnderAndroidGestureBar} from './utils/edge-to-edge';
import {keepInstallPrompt} from './utils/installed-app';
import {createOfflinePersistence, hasSavedAccount} from './utils/offline-storage';
import {registerOfflineShell} from './utils/register-offline-shell';

let leaveAttempt: BeforeUnloadEvent | undefined;

window.addEventListener('beforeunload', (event) => {
  leaveAttempt = event;
});
const clearLeaveAttempt = () => {
  leaveAttempt = undefined;
};
window.addEventListener('pointerdown', clearLeaveAttempt, {capture: true, passive: true});
window.addEventListener('keydown', clearLeaveAttempt, {capture: true, passive: true});
window.addEventListener('vite:preloadError', ({payload}) => {
  if (leaveAttempt?.defaultPrevented === false && isModuleNotFoundError(payload)) {
    // Browsers can reject the import after beforeunload. TanStack Router recognizes missing chunks
    // by their error message prefix and would reload the departing document.
    payload.message = `Document navigation interrupted the import: ${payload.message}`;
  }
});

// Back can restore this page from the browser's back-forward cache with the account and data it
// had when it was left, which need not match this browser's session any more
// (docs/adr/0004-back-reloads-restored-pages.md). Browsers report a restored page visible before
// its pageshow, so the page stops acting as soon as it is frozen.
window.addEventListener('pagehide', (event) => {
  if (event.persisted) leavePage();
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  if (keepRestoredPageForLogout()) {
    void completePendingLogout().catch(() => {
      /* Retried on reconnect or the next request, as after any unconfirmed logout. */
    });
    return;
  }
  document.documentElement.style.visibility = 'hidden';
  location.reload();
});

drawUnderAndroidGestureBar();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('No root element found');
const root = ReactDOM.createRoot(rootElement, {
  onCaughtError: (error, errorInfo) => {
    void import('./utils/monitoring').then(({reportCaughtError}) => reportCaughtError(error));
    console.error(error, errorInfo.componentStack);
  },
});

// Logout is coordinated across tabs with Web Locks, which browsers expose only on HTTPS and
// localhost. Without them a signed-out session could be trusted again, so the app does not start.
if (!('locks' in navigator)) {
  root.render(
    <ThemeProvider storageKey='vite-ui-theme'>
      <SecureConnectionRequired />
    </ThemeProvider>,
  );
} else {
  const persistOptions = createOfflinePersistence(queryClient, signOut);
  registerOfflineShell();
  keepInstallPrompt();
  void import('./utils/monitoring').then(({startMonitoring}) => startMonitoring());

  const appRoot = (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <App />
    </PersistQueryClientProvider>
  );
  // Each route's component is a separate chunk. Loading the first page's chunks before rendering
  // lets the page subscribe to the opening requests (useAppOpenBankRefresh) while they are in
  // flight, instead of mounting after they finish and fetching again.
  const [initialRoutes] = router.getMatchedRoutes(router.state.location.pathname);
  const loadInitialPage = () =>
    Promise.all([
      ...initialRoutes.map(async (route) => router.loadRouteChunk(route)),
      preloadSettings(router.state.location),
    ]).catch(() => {
      /* The router loads the chunk again, and reloads the page if it is gone. */
    });
  // Without a saved account this browser is often signed out (new, or its data was cleared), so the
  // session check comes first. When Wisp answers that there is no session, it renders at once and
  // the router shows login. Otherwise the early result is dropped and the start continues as with a
  // saved account: App checks the session itself once the page's code has loaded.
  const loadInitialPageForSession = async () => {
    queryClient.removeQueries({queryKey: CURRENT_ACCOUNT_KEY, exact: true});
    await loadInitialPage();
  };
  // Offline, the check would wait for a connection; App shows that Wisp cannot be reached instead.
  const ready =
    hasSavedAccount() || !onlineManager.isOnline()
      ? loadInitialPage()
      : queryClient
          .fetchQuery({...currentAccountQuery, meta: {background: true}})
          .then(loadInitialPageForSession, (error: unknown) =>
            error instanceof HttpError && error.status === 401
              ? undefined
              : loadInitialPageForSession(),
          );
  void ready.then(() =>
    root.render(import.meta.env.DEV ? <React.StrictMode>{appRoot}</React.StrictMode> : appRoot),
  );
}
