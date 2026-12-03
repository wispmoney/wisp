import {createFileRoute} from '@tanstack/react-router';

import {MerchantLogoStyleSwitcher} from '@/features/settings/components/merchant-logo-style-switcher';
import {SettingsGroup} from '@/features/settings/components/settings-group';
import {ThemeSwitcher} from '@/features/settings/components/theme-switcher';

export const Route = createFileRoute('/settings/appearance/')({
  component: SettingsAppearanceIndex,
});

function SettingsAppearanceIndex() {
  return (
    <div className='space-y-10'>
      <SettingsGroup
        id='theme-heading'
        title='Theme'
        description="System follows your device's light or dark setting."
      >
        <ThemeSwitcher />
      </SettingsGroup>
      <SettingsGroup
        id='merchant-logos-heading'
        title='Merchant logos'
        description='How logos look beside your transactions.'
      >
        <MerchantLogoStyleSwitcher />
      </SettingsGroup>
    </div>
  );
}
