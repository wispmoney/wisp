import type {QueryClient} from '@tanstack/react-query';

const LOADED_AFTER_QUIET_MS = 1500;

function registerOfflineShell() {
  void navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
      updateViaCache: 'none',
    })
    .catch(() => {});
  // apps/web/docs/pwa.md, "Offline shell": a page the worker's claim missed asks the worker to claim it.
  void navigator.serviceWorker.ready.then((registration) => {
    if (!navigator.serviceWorker.controller) registration.active?.postMessage('claim');
  });
}

export function registerOfflineShellOnceLoaded(queryClient: QueryClient) {
  if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return;
  let quiet: number | undefined;
  const waitForQuiet = () => {
    window.clearTimeout(quiet);
    if (queryClient.isFetching() > 0) return;
    quiet = window.setTimeout(() => {
      stopWaiting();
      registerOfflineShell();
    }, LOADED_AFTER_QUIET_MS);
  };
  const stopWaiting = queryClient.getQueryCache().subscribe(waitForQuiet);
  waitForQuiet();
}
