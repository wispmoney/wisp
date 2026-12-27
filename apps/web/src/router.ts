import {type ParsedLocation, createRouter} from '@tanstack/react-router';

import {BrokenPage} from './components/shared/layout/broken-page';
import {NotFound} from './components/shared/layout/not-found';
import {routeTree} from './routeTree.gen';
import {PAGE_SCROLLER, keepPageScrollForBack} from './utils/page-scroller';

export const router = createRouter({
  routeTree,
  basepath: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
  context: {
    isAuthenticated: undefined!,
    isEmailVerified: undefined!,
    shownLocation: (): ParsedLocation | undefined => router.state.resolvedLocation,
  },
  notFoundMode: 'root',
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: BrokenPage,
  scrollToTopSelectors: [PAGE_SCROLLER],
});

keepPageScrollForBack(router);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
