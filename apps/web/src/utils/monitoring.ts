import {type Account, type ErrorTrackingConfig, routeTemplate} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {queryClient} from '@/query-client';
import {router} from '@/router';

import {reportWebVitals} from './web-vitals-report';

const API_BASE_URL = import.meta.env.VITE_API_URL;

let reportError: ((error: unknown) => void) | undefined;

export function routeTemplateOf(pathname: string): string {
  const page: {id: string} | undefined = router.getMatchedRoutes(pathname)[2];
  return page ? routeTemplate(page.id) : '/not-found';
}

export const currentRouteTemplate = () => routeTemplateOf(router.state.location.pathname);

/**
 * An error a React error boundary caught, which never reaches the window's error handlers. The router's not-found
 * signal also passes through boundaries, and is no error.
 */
export function reportCaughtError(error: unknown) {
  if (error instanceof Error) reportError?.(error);
}

export function startMonitoring() {
  measureSpeed(currentRouteTemplate());

  void fetch(`${API_BASE_URL}/error-tracking`)
    .then((response) => (response.ok ? (response.json() as Promise<ErrorTrackingConfig>) : null))
    .then(async (config) => {
      if (!config?.dsn) return;
      const {startErrorTracking} = await import('./error-tracking');
      reportError = startErrorTracking(config.dsn);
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
      // The report goes out while the page is being hidden or closed.
      keepalive: true,
    }).catch(() => {});
  });
}
