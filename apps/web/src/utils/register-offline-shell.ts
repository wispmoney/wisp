import type {QueryClient} from '@tanstack/react-query';
import type {AnyRouter} from '@tanstack/react-router';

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

export function registerOfflineShellOnceLoaded(queryClient: QueryClient, router: AnyRouter) {
  if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return;
  let quiet: number | undefined;
  const waitForQuiet = () => {
    window.clearTimeout(quiet);
    quiet = window.setTimeout(() => {
      if (queryClient.isFetching() > 0 || router.state.status === 'pending') return;
      stopWaiting.forEach((stop) => stop());
      registerOfflineShell();
    }, LOADED_AFTER_QUIET_MS);
  };
  const stopWaiting = [
    queryClient.getQueryCache().subscribe(waitForQuiet),
    router.subscribe('onResolved', waitForQuiet),
  ];
  waitForQuiet();
}
