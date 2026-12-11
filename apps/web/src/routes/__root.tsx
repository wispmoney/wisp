import {
  HeadContent,
  Outlet,
  type ParsedLocation,
  createRootRouteWithContext,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router';
import {TanStackRouterDevtools} from '@tanstack/router-devtools';
import {Suspense} from 'react';

import {AppPhoneHeader, AppSidebar, AppTabBar} from '@/components/shared/layout/app-nav';
import {ContentThemeColor} from '@/components/shared/layout/content-theme-color';
import {PhoneSubPageSlotProvider} from '@/components/shared/layout/phone-sub-page-bar';
import {OfflineStatus} from '@/components/shared/offline-status';
import {SidebarInset, SidebarProvider} from '@/components/ui/sidebar';
import {AddDataDrop, AddDataProvider} from '@/features/add-data/components/add-data-provider';
import {MONTH_PATTERN} from '@/features/dashboard/utils/month';
import {DeviceAlerts} from '@/features/notifications/components/device-alerts';
import {
  loadSettingsDialog,
  loadSettingsSectionContent,
  useSettingsView,
  validateSettingsSearch,
} from '@/features/settings/utils/settings-address';
import {isMobileScreen} from '@/hooks/use-is-mobile';
import {appHead} from '@/utils/page-title';

export const Route = createRootRouteWithContext<{
  isAuthenticated: boolean;
  isEmailVerified: boolean;
}>()({
  component: Root,
  head: appHead,
  validateSearch: validateSettingsSearch,
  beforeLoad: ({location}) => {
    openRetiredDialogLinks(location);
    const view = validateSettingsSearch(location.search).settings;
    if (!view) return;
    void loadSettingsDialog();
    // A section loads beside the dialog, so it mounts with it and shares its first requests. A phone's section list
    // shows no section.
    if (view !== 'index' || !isMobileScreen()) void loadSettingsSectionContent();
  },
});

/**
 * Links that open a merchant (`?merchants=open`, `?merchant=`) or a recurring series (`?recurring=open`, `?series=`)
 * over any page land on Insights or Recurring, with that merchant or series open. A month opened over Home or
 * Insights (`?month=YYYY-MM`) lands on its own page.
 */
function openRetiredDialogLinks({pathname, search}: ParsedLocation) {
  const {recurring, series, merchants, merchant, month} = search as Record<string, unknown>;
  const page = pathname.replace(/\/$/, '');
  if (
    (page === '' || page === '/insights') &&
    typeof month === 'string' &&
    MONTH_PATTERN.test(month)
  )
    throw redirect({to: '/insights/months/$month', params: {month}, replace: true});
  if (page !== '/recurring' && (recurring === 'open' || typeof series === 'string'))
    throw redirect({
      to: '/recurring',
      search: typeof series === 'string' ? {series} : {},
      replace: true,
    });
  if (page !== '/insights' && (merchants === 'open' || typeof merchant === 'string'))
    throw redirect({
      to: '/insights',
      search: typeof merchant === 'string' ? {merchant} : {},
      replace: true,
    });
}

// The router's loader reloads the page when a deploy has removed the chunk, as route chunks do.
const SettingsDialog = lazyRouteComponent(loadSettingsDialog, 'SettingsDialog');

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
    <SidebarProvider>
      <HeadContent />
      <ContentThemeColor />
      <AddDataProvider>
        <AppSidebar />
        <SidebarInset>
          <PhoneSubPageSlotProvider>
            <AppPhoneHeader />
            {/* Desktop has no header, so the offline label sits above the column's top-right corner. */}
            <div className='absolute top-2 right-4 z-10 max-md:hidden'>
              <OfflineStatus />
            </div>
            {/* Reserves the tab bar's 3.5rem row plus its 1px top border. */}
            {/* Relative for the overlay that files dragged over any page show. */}
            <main className='relative min-w-0 max-md:pb-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))]'>
              <AddDataDrop />
              <Outlet />
            </main>
          </PhoneSubPageSlotProvider>
        </SidebarInset>
        <AppTabBar />
        <DeviceAlerts />
        <Settings />
        {import.meta.env.DEV && <TanStackRouterDevtools position='bottom-right' />}
      </AddDataProvider>
    </SidebarProvider>
  );
}
