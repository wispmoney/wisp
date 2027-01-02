import {type ParsedLocation, createRouter} from '@tanstack/react-router';

import {ROUTER_SETTINGS} from './components/shell/router-settings';
import {currentAddressOf} from './features/settings/utils/settings-address';
import {routeTree} from './routeTree.gen';
import {forgetBrowserMoveAtNextStep, noticeBrowserMovesBefore} from './utils/browser-moved-page';
import {followAmountsInOtherTabs} from './utils/hidden-amounts';
import {followPageChanges} from './utils/page-changes';
import {keepPageScrollForBack} from './utils/page-scroller';
import {redrawPagesWithAmounts} from './utils/redraw-pages';

export const router = noticeBrowserMovesBefore(() =>
  createRouter({
    routeTree,
    basepath: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
    context: {
      isAuthenticated: undefined!,
      isEmailVerified: undefined!,
      shownLocation: (): ParsedLocation | undefined => router.state.resolvedLocation,
    },
    ...ROUTER_SETTINGS,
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
