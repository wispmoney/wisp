import {createRouter} from '@tanstack/react-router';

import {NotFound} from './components/shared/layout/not-found';
import {routeTree} from './routeTree.gen';
import {trackHistoryTrail} from './utils/history-trail';
import {PAGE_SCROLLER} from './utils/page-scroller';

export const router = createRouter({
  routeTree,
  basepath: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
  context: {
    isAuthenticated: undefined!,
    isEmailVerified: undefined!,
  },
  notFoundMode: 'root',
  defaultNotFoundComponent: NotFound,
  scrollRestoration: true,
  scrollToTopSelectors: [PAGE_SCROLLER],
});

trackHistoryTrail(router.history);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
