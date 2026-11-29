import {Outlet, createFileRoute, useLocation} from '@tanstack/react-router';

import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {PhoneSubPageBar} from '@/components/shared/layout/phone-sub-page-bar';
import {SettingsSectionNav} from '@/features/settings/components/settings-nav';
import {settingsSectionAt} from '@/features/settings/sections';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/settings')({
  head: pageHead('Settings'),
  component: SettingsLayout,
  beforeLoad: ({context}) => {
    handleAuthenticatedRedirect(context);
  },
});

/**
 * Desktop: the title over the section list and the open section. Phones: the list or one section, with the way back
 * and the title in the header.
 */
function SettingsLayout() {
  // The location being opened, which Link also marks: matchRoute keeps the previous section until the next one loads.
  const section = useLocation({select: (location) => settingsSectionAt(location.pathname)});
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <AppBodyLayout>
        {section ? (
          <PhoneSubPageBar back={{to: '/settings', label: 'Settings'}} title={section.label} />
        ) : (
          // Settings opens over whatever page its gear was tapped on, so back returns there.
          <PhoneSubPageBar back={{leave: '/settings'}} title='Settings' />
        )}
        <Outlet />
      </AppBodyLayout>
    );
  }

  return (
    <AppBodyLayout>
      <h1 className='text-page-title'>Settings</h1>
      <div className='mt-6 grid grid-cols-[--spacing(52)_minmax(0,--spacing(160))] items-start gap-8 max-lg:grid-cols-[--spacing(44)_minmax(0,1fr)] max-lg:gap-6'>
        <SettingsSectionNav current={section} />
        <div>
          {section && <h2 className='mb-4 text-section-title'>{section.label}</h2>}
          <Outlet />
        </div>
      </div>
    </AppBodyLayout>
  );
}
