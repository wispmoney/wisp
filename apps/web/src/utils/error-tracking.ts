import {
  addBreadcrumb,
  browserApiErrorsIntegration,
  captureException,
  dedupeIntegration,
  eventFiltersIntegration,
  functionToStringIntegration,
  globalHandlersIntegration,
  init,
  linkedErrorsIntegration,
} from '@sentry/browser';

import {router} from '@/router';

import {scrubBreadcrumb, scrubErrorEvent} from './error-event-scrub';
import {currentRouteTemplate, routeTemplateOf} from './monitoring';

/**
 * Sends this page's uncaught errors to the error tracker at `dsn`, each named by its route template and carrying the
 * route templates navigated through. Returns the reporter for errors a React error boundary caught.
 */
export function startErrorTracking(dsn: string): (error: unknown) => void {
  // Without the default integrations the SDK records no clicks, console output, requests or page URLs; these only
  // capture errors and their causes.
  init({
    dsn,
    release: import.meta.env.VITE_RELEASE || undefined,
    defaultIntegrations: false,
    integrations: [
      eventFiltersIntegration(),
      functionToStringIntegration(),
      browserApiErrorsIntegration(),
      globalHandlersIntegration(),
      linkedErrorsIntegration(),
      dedupeIntegration(),
    ],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    sendClientReports: false,
    beforeBreadcrumb: scrubBreadcrumb,
    // Named when sent, so an error names the page it happened on.
    beforeSend: (event) => scrubErrorEvent({...event, transaction: currentRouteTemplate()}),
  });

  let route = currentRouteTemplate();
  router.history.subscribe(({location}) => {
    const from = route;
    route = routeTemplateOf(location.pathname);
    if (route !== from) addBreadcrumb({category: 'navigation', data: {from, to: route}});
  });

  return (error) => captureException(error);
}
