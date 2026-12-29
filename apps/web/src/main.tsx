import '@fontsource-variable/geist';
import '@fontsource-variable/inter';
import '@fontsource-variable/newsreader/opsz.css';
import {onlineManager} from '@tanstack/react-query';
import {PersistQueryClientProvider} from '@tanstack/react-query-persist-client';
import {CatchBoundary} from '@tanstack/react-router';
import {isModuleNotFoundError} from '@tanstack/router-core';
import type {Account} from '@wisp/contracts';
import React from 'react';
import ReactDOM from 'react-dom/client';

import {BrokenApp} from '@/components/shared/layout/broken-page';
import {SecureConnectionRequired} from '@/components/shared/layout/secure-connection-required';
import {isSavedBankData, savedBankRoots} from '@/features/banking/api/saved-bank-data';
import {watchMonthStart} from '@/features/banking/api/watch-month-start';
import {CURRENT_ACCOUNT_KEY, currentAccountQuery} from '@/hooks/use-current-account';
import {ThemeProvider} from '@/providers/theme.provider';

import {App} from './app';
import './assets/fonts/fonts.css';
import './index.css';
import {connectPages, queryClient, signOutHere} from './query-client';
import {router, shownAddress} from './router';
import {HttpError, finishLogoutOnRestoredPage, leavePage} from './utils/api';
import {ignoreDoublePresses} from './utils/double-press';
import {drawUnderAndroidGestureBar} from './utils/edge-to-edge';
import {keepInstallPrompt} from './utils/installed-app';
import {clearSavedCopies, createOfflinePersistence, hasSavedAccount} from './utils/offline-storage';
import {rememberPagesBefore} from './utils/page-before';
import {registerOfflineShellOnceLoaded} from './utils/register-offline-shell';
import {startFont, withinPageWait, withinTitleWait} from './utils/start-font';
import './utils/zod-messages';

connectPages({router, shownAddress});

rememberPagesBefore(
  router,
  () => queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY)?.id,
);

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
    // TanStack Router: reloads the page for an import error whose message reads like a missing chunk's.
    // Chrome: rejects a dynamic import still loading when the page unloads.
    payload.message = `Document navigation interrupted the import: ${payload.message}`;
  }
});

// docs/adr/0004-back-reloads-restored-pages.md, "Back reloads a page the browser restores": a restored page reloads.
// Chrome: reports a restored page visible before its pageshow.
window.addEventListener('pagehide', (event) => {
  if (event.persisted) leavePage();
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  if (finishLogoutOnRestoredPage(clearSavedCopies)) return;
  document.documentElement.style.visibility = 'hidden';
  location.reload();
});

ignoreDoublePresses();
drawUnderAndroidGestureBar();

const PAGES_WITHOUT_INTER = [
  '/transactions',
  '/login',
  '/signup',
  '/verify-email',
  '/reset-password',
  '/reminder-off',
  '/help',
  '/privacy',
  '/terms',
];

const isSavedOnDevice = () =>
  'serviceWorker' in navigator && navigator.serviceWorker.controller !== null;

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('No root element found');
const root = ReactDOM.createRoot(rootElement, {
  onCaughtError: (error, errorInfo) => {
    void import('./utils/monitoring').then(({reportCaughtError}) => reportCaughtError(error));
    console.error(error, errorInfo.componentStack);
  },
});

// Web Locks API: browsers expose it only on HTTPS and localhost.
if (!('locks' in navigator)) {
  root.render(
    <ThemeProvider storageKey='vite-ui-theme'>
      <SecureConnectionRequired />
    </ThemeProvider>,
  );
} else {
  watchMonthStart(queryClient);
  const persistOptions = createOfflinePersistence(queryClient, {
    signOut: signOutHere,
    savedBankRoots,
    isSavedBankData,
  });
  keepInstallPrompt();
  void import('./utils/monitoring').then(({startMonitoring}) => startMonitoring(router));

  const appRoot = (
    <ThemeProvider storageKey='vite-ui-theme'>
      <CatchBoundary getResetKey={() => null} errorComponent={BrokenApp}>
        <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
          <App />
        </PersistQueryClientProvider>
      </CatchBoundary>
    </ThemeProvider>
  );
  const {pathname} = router.state.location;
  if (!PAGES_WITHOUT_INTER.includes(pathname)) void startFont('Inter Variable');
  const [initialRoutes] = router.getMatchedRoutes(pathname);
  const loadInitialPage = () => {
    if (pathname === '/') void startFont('Newsreader Figures');
    // TanStack Router: loads a failed chunk again, and reloads the page if it is gone.
    return Promise.all([
      ...initialRoutes.map(async (route) => router.loadRouteChunk(route)),
      withinPageWait(startFont('Geist Variable')),
    ])
      .then(() =>
        pathname !== '/' && isSavedOnDevice()
          ? withinTitleWait(startFont('Newsreader Variable'))
          : undefined,
      )
      .catch(() => undefined);
  };
  const loadInitialPageAndCheckSessionAgain = async () => {
    queryClient.removeQueries({queryKey: CURRENT_ACCOUNT_KEY, exact: true});
    await loadInitialPage();
  };
  const isSignedOut = (error: unknown) => error instanceof HttpError && error.status === 401;
  // apps/web/docs/frontend-conventions.md, "Routing and URL state": start-up without a saved account checks the
  // session.
  const ready =
    hasSavedAccount() || !onlineManager.isOnline()
      ? loadInitialPage()
      : queryClient
          .fetchQuery({...currentAccountQuery, meta: {background: true}})
          .then(loadInitialPage, (error: unknown) =>
            isSignedOut(error)
              ? void startFont('Newsreader Variable')
              : loadInitialPageAndCheckSessionAgain(),
          );
  void ready.then(() => {
    root.render(import.meta.env.DEV ? <React.StrictMode>{appRoot}</React.StrictMode> : appRoot);
    registerOfflineShellOnceLoaded(queryClient, router);
  });
}
