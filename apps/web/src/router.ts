import {createBrowserHistory, createRouter} from '@tanstack/react-router';

import {NotFound} from './components/shared/layout/not-found';
import {routeTree} from './routeTree.gen';
import {trackHistoryTrail} from './utils/history-trail';

export const router = createRouter({
  routeTree,
  history: createBrowserHistory({
    window: {
      history: window.history,
      location: window.location,
      document,
      addEventListener(type: string, listener: EventListener, options?: AddEventListenerOptions) {
        // Wisp has no navigation blockers. Firefox excludes pages with beforeunload listeners
        // from the back-forward cache, even when TanStack has no blockers to check.
        if (type !== 'beforeunload') window.addEventListener(type, listener, options);
      },
      removeEventListener: window.removeEventListener.bind(window),
    },
  }),
  basepath: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
  context: {
    isAuthenticated: undefined!,
    isEmailVerified: undefined!,
  },
  notFoundMode: 'root',
  defaultNotFoundComponent: NotFound,
});

trackHistoryTrail(router.history);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
