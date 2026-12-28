import {usePrefetchQuery} from '@tanstack/react-query';
import {
  HeadContent,
  Outlet,
  type ParsedLocation,
  createRootRouteWithContext,
  useMatch,
} from '@tanstack/react-router';
import {TanStackRouterDevtools} from '@tanstack/router-devtools';

import {BrokenApp} from '@/components/shared/layout/broken-page';
import {PageMovement} from '@/components/shared/layout/page-movement';
import {PageStepContext} from '@/components/shared/layout/page-step-context';
import {PhoneFrameProvider} from '@/components/shared/layout/phone-frame';
import {AppShell} from '@/components/shell/app-shell';
import {QuickSearchProvider} from '@/components/shell/quick-search-provider';
import {SettingsReturnFocus} from '@/components/shell/settings-return-focus';
import {TooltipProvider} from '@/components/ui/tooltip';
import {AddDataDrop, AddDataProvider} from '@/features/add-data/components/add-data-provider';
import {DeviceAlerts} from '@/features/notifications/components/device-alerts';
import {reportingCurrencyQueryOptions} from '@/features/reporting-currency/api/use-reporting-currency';
import {usePageStep} from '@/hooks/use-page-step';
import {appHead} from '@/utils/page-title';

export const Route = createRootRouteWithContext<{
  isAuthenticated: boolean;
  isEmailVerified: boolean;
  shownLocation: () => ParsedLocation | undefined;
}>()({
  component: Root,
  errorComponent: BrokenApp,
  head: appHead,
  beforeLoad: ({location}) => ({entry: location.state}),
});

function EarlyReads() {
  usePrefetchQuery({...reportingCurrencyQueryOptions, meta: {background: true}});
  return null;
}

function Root() {
  const {isAuthenticated, isEmailVerified} = Route.useRouteContext();
  const isAddingData = useMatch({from: '/add-data', shouldThrow: false}) !== undefined;
  const isConfirmingEmail = useMatch({from: '/verify-email', shouldThrow: false}) !== undefined;

  const isInApp = isAuthenticated && isEmailVerified && !isConfirmingEmail;
  const pageStep = usePageStep(isInApp);

  if (!isInApp) {
    return (
      <>
        <HeadContent />
        <main>
          <Outlet />
        </main>
        {import.meta.env.DEV && <TanStackRouterDevtools position='bottom-right' />}
      </>
    );
  }

  return (
    <PageStepContext value={pageStep}>
      <TooltipProvider delayDuration={0}>
        <HeadContent />
        <EarlyReads />
        <AddDataProvider>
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
          <DeviceAlerts />
          <SettingsReturnFocus />
          {import.meta.env.DEV && <TanStackRouterDevtools position='bottom-right' />}
        </AddDataProvider>
      </TooltipProvider>
    </PageStepContext>
  );
}
