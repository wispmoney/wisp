import {createRouter} from '@tanstack/react-router';

import {BrokenPage} from './components/shared/layout/broken-page';
import {NotFound} from './components/shared/layout/not-found';
import {trackSettingsBackground} from './features/settings/utils/settings-address';
import {routeTree} from './routeTree.gen';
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
  defaultErrorComponent: BrokenPage,
  scrollToTopSelectors: [PAGE_SCROLLER],
  unmaskOnReload: true,
});

keepPageScrollForBack(router);
trackSettingsBackground(router);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
