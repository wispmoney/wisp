import {createRouter} from '@tanstack/react-router';

import {NotFound} from './components/shared/layout/not-found';
import {trackSettingsBackground} from './features/settings/utils/settings-address';
import {routeTree} from './routeTree.gen';
import {trackHistoryTrail} from './utils/history-trail';
import {PAGE_SCROLLER, keepPageScrollForBack} from './utils/page-scroller';

export const router = createRouter({
  routeTree,
  basepath: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
  context: {
    isAuthenticated: undefined!,
    isEmailVerified: undefined!,
  },
  notFoundMode: 'root',
  defaultNotFoundComponent: NotFound,
  scrollToTopSelectors: [PAGE_SCROLLER],
  // A reload of Settings' address opens it over Home, as a fresh arrival does.
  unmaskOnReload: true,
});

trackHistoryTrail(router.history);
keepPageScrollForBack(router);
trackSettingsBackground(router);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
