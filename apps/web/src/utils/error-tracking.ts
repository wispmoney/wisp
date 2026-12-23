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

export function startErrorTracking(dsn: string): (error: unknown) => void {
  // Sentry: without its default integrations the SDK records no clicks, console output, requests or page URLs.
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
    beforeSend: (event, hint) =>
      scrubErrorEvent({...event, transaction: currentRouteTemplate()}, hint),
  });

  let route = currentRouteTemplate();
  router.history.subscribe(({location}) => {
    const from = route;
    route = routeTemplateOf(location.pathname);
    if (route !== from) addBreadcrumb({category: 'navigation', data: {from, to: route}});
  });

  return (error) => captureException(error);
}
