import type {RegisteredRouter} from '@tanstack/react-router';
import {type Account, type ErrorTrackingConfig, routeTemplate} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {queryClient} from '@/query-client';

import {reportWebVitals} from './web-vitals-report';

const API_BASE_URL = import.meta.env.VITE_API_URL;

let reportError: ((error: unknown) => void) | undefined;

export function routeTemplateOf(
  router: RegisteredRouter,
  pathname = router.state.location.pathname,
): string {
  const page: {id: string} | undefined = router.getMatchedRoutes(pathname)[2];
  return page ? routeTemplate(page.id) : '/not-found';
}

// React: an error an error boundary caught never reaches the window's error handlers.
// TanStack Router: its not-found signal also passes through error boundaries.
export function reportCaughtError(error: unknown) {
  if (error instanceof Error) reportError?.(error);
}

export function startMonitoring(router: RegisteredRouter) {
  measureSpeed(routeTemplateOf(router));

  void fetch(`${API_BASE_URL}/error-tracking`)
    .then((response) => (response.ok ? (response.json() as Promise<ErrorTrackingConfig>) : null))
    .then(async (config) => {
      if (!config?.dsn) return;
      const {startErrorTracking} = await import('./error-tracking');
      reportError = startErrorTracking(config.dsn, router);
    })
    .catch(() => {});
}

function measureSpeed(route: string) {
  reportWebVitals(route, (report) => {
    const account = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
    if (!account?.isEmailVerified) return;
    void fetch(`${API_BASE_URL}/web-vitals`, {
      method: 'POST',
      credentials: 'include',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(report),
      // https://fetch.spec.whatwg.org/#request-keepalive-flag: a keepalive request outlives the page that sends it.
      keepalive: true,
    }).catch(() => {});
  });
}
