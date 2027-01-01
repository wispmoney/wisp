import {type ParsedLocation, createRouter} from '@tanstack/react-router';

import {BrokenPage} from './components/shared/layout/broken-page';
import {NotFound} from './components/shared/layout/not-found';
import {currentAddressOf} from './features/settings/utils/settings-address';
import {routeTree} from './routeTree.gen';
import {forgetBrowserMoveAtNextStep, noticeBrowserMovesBefore} from './utils/browser-moved-page';
import {followAmountsInOtherTabs} from './utils/hidden-amounts';
import {followPageChanges} from './utils/page-changes';
import {PAGE_SCROLLER, keepPageScrollForBack} from './utils/page-scroller';
import {redrawPagesWithAmounts} from './utils/redraw-pages';

export const router = noticeBrowserMovesBefore(() =>
  createRouter({
    routeTree,
    basepath: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
    context: {
      isAuthenticated: undefined!,
      isEmailVerified: undefined!,
      isDemo: undefined!,
      shownLocation: (): ParsedLocation | undefined => router.state.resolvedLocation,
    },
    notFoundMode: 'root',
    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: BrokenPage,
    scrollToTopSelectors: [PAGE_SCROLLER],
  }),
);

export const shownAddress = () => currentAddressOf(router.state.location);

forgetBrowserMoveAtNextStep(router);
keepPageScrollForBack(router);
followPageChanges({history: router.history, state: () => router.state});
followAmountsInOtherTabs();
redrawPagesWithAmounts(router);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
