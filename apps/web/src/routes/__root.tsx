import {HeadContent, Outlet, createRootRouteWithContext, useMatch} from '@tanstack/react-router';
import {TanStackRouterDevtools} from '@tanstack/router-devtools';
import {Suspense} from 'react';

import {BrokenApp} from '@/components/shared/layout/broken-page';
import {PhoneFrameProvider} from '@/components/shared/layout/phone-frame';
import {AppShell} from '@/components/shell/app-shell';
import {TooltipProvider} from '@/components/ui/tooltip';
import {AddDataDrop, AddDataProvider} from '@/features/add-data/components/add-data-provider';
import {DeviceAlerts} from '@/features/notifications/components/device-alerts';
import {
  SettingsDialog,
  preloadSettings,
  useNoteAppShown,
} from '@/features/settings/utils/settings-address';
import {useSettingsView, validateSettingsSearch} from '@/hooks/use-settings-view';
import {appHead} from '@/utils/page-title';

export const Route = createRootRouteWithContext<{
  isAuthenticated: boolean;
  isEmailVerified: boolean;
}>()({
  component: Root,
  errorComponent: BrokenApp,
  head: appHead,
  validateSearch: validateSettingsSearch,
  beforeLoad: ({location}) => {
    void preloadSettings(location);
    return {entry: location.state};
  },
});

function Settings() {
  const view = useSettingsView();
  if (!view) return null;
  return (
    <Suspense>
      <SettingsDialog view={view} />
    </Suspense>
  );
}

function Root() {
  const {isAuthenticated, isEmailVerified} = Route.useRouteContext();
  useNoteAppShown();
  const isAddingData = useMatch({from: '/add-data', shouldThrow: false}) !== undefined;

  if (!isAuthenticated || !isEmailVerified) {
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
    <TooltipProvider delayDuration={0}>
      <HeadContent />
      <AddDataProvider>
        {isAddingData ? (
          <AddDataDrop />
        ) : (
          <PhoneFrameProvider>
            <AppShell>
              <div data-testid='page-content' className='relative min-w-0'>
                <AddDataDrop />
                <Outlet />
              </div>
            </AppShell>
          </PhoneFrameProvider>
        )}
        <DeviceAlerts />
        <Settings />
        {import.meta.env.DEV && <TanStackRouterDevtools position='bottom-right' />}
      </AddDataProvider>
    </TooltipProvider>
  );
}
