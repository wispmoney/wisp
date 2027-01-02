import {usePrefetchQuery} from '@tanstack/react-query';
import {
  HeadContent,
  Outlet,
  type ParsedLocation,
  createRootRouteWithContext,
  redirect,
  useMatch,
  useMatches,
} from '@tanstack/react-router';
import {TanStackRouterDevtools} from '@tanstack/router-devtools';
import {Suspense} from 'react';

import {DetailsPlaceProvider} from '@/components/shared/details-place';
import {BrokenApp} from '@/components/shared/layout/broken-page';
import {PageMovement} from '@/components/shared/layout/page-movement';
import {PageStepContext} from '@/components/shared/layout/page-step-context';
import {PhoneFrameProvider} from '@/components/shared/layout/phone-frame';
import {AppShell} from '@/components/shell/app-shell';
import {preloadDetails} from '@/components/shell/details/details-code';
import {DetailsHost} from '@/components/shell/details/details-host';
import {PageLandings} from '@/components/shell/page-landings';
import {QuickSearchProvider} from '@/components/shell/quick-search-provider';
import {SettingsReturnFocus} from '@/components/shell/settings-return-focus';
import {AddDataDrop, AddDataProvider} from '@/features/add-data/components/add-data-provider';
import {DeviceAlerts} from '@/features/notifications/components/device-alerts';
import {reportingCurrencyQueryOptions} from '@/features/reporting-currency/api/use-reporting-currency';
import {isWide} from '@/hooks/use-is-wide';
import {usePageStep} from '@/hooks/use-page-step';
import {detailsIn, detailsSearchSchema, mayMove} from '@/utils/details-address';
import {appHead} from '@/utils/page-title';

export const Route = createRootRouteWithContext<{
  isAuthenticated: boolean;
  isEmailVerified: boolean;
  isDemo: boolean;
  shownLocation: () => ParsedLocation | undefined;
}>()({
  component: Root,
  errorComponent: BrokenApp,
  head: appHead,
  validateSearch: detailsSearchSchema,
  beforeLoad: async ({location, context}) => {
    const {pathname, search, state} = location;
    if (mayMove(search)) {
      const place = await import('@/utils/place-for-details').then(
        ({placeForDetails}) => placeForDetails({pathname, search, state}, isWide()),
        () => undefined,
      );
      if (place) throw redirect({...place, replace: true});
    }
    const details = context.isAuthenticated && detailsIn(pathname, search);
    if (details) await preloadDetails(details.kind);
    return {entry: state};
  },
});

const OUTSIDE_APP: ReadonlySet<string> = new Set([
  '/demo',
  '/login',
  '/reset-password',
  '/signup',
  '/verify-email',
]);

function EarlyReads() {
  usePrefetchQuery({...reportingCurrencyQueryOptions, meta: {background: true}});
  return null;
}

function Root() {
  const {isAuthenticated, isEmailVerified} = Route.useRouteContext();
  const isAddingData = useMatch({from: '/add-data', shouldThrow: false}) !== undefined;
  const isOutsideApp = useMatches({
    select: (matches) => matches.some(({routeId}) => OUTSIDE_APP.has(routeId)),
  });

  const isInApp = isAuthenticated && isEmailVerified && !isOutsideApp;
  const pageStep = usePageStep(isInApp);

  if (!isInApp) {
    return (
      <>
        <HeadContent />
        <PageLandings />
        <main>
          <Outlet />
        </main>
        {import.meta.env.DEV && <TanStackRouterDevtools position='bottom-right' />}
      </>
    );
  }

  return (
    <PageStepContext value={pageStep}>
      <HeadContent />
      <PageLandings />
      <EarlyReads />
      <AddDataProvider>
        <DetailsPlaceProvider>
          {isAddingData ? (
            <AddDataDrop />
          ) : (
            <QuickSearchProvider>
              <PhoneFrameProvider>
                <AppShell>
                  <div data-testid='page-content' className='relative min-w-0'>
                    <AddDataDrop />
                    <PageMovement>
                      <Outlet />
                    </PageMovement>
                  </div>
                </AppShell>
              </PhoneFrameProvider>
            </QuickSearchProvider>
          )}
          <Suspense>
            <DetailsHost />
          </Suspense>
        </DetailsPlaceProvider>
        <DeviceAlerts />
        <SettingsReturnFocus />
        {import.meta.env.DEV && <TanStackRouterDevtools position='bottom-right' />}
      </AddDataProvider>
    </PageStepContext>
  );
}
