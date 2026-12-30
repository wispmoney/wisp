import {PropertyGroup} from '@/components/core/property-row';
import {InstallSetting} from '@/features/install/components/install-setting';
import {ReportingCurrencyRow} from '@/features/reporting-currency/components/reporting-currency-row';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {AiCategorizationSetting} from './ai-categorization-setting';
import {HideAmountsSetting} from './hide-amounts-setting';
import {MonthStartRow} from './month-start-row';
import {ThemeSwitcher} from './theme-switcher';
import {TimeZoneRow} from './time-zone-row';
import {VibrationSetting} from './vibration-setting';

export function PreferencesSettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});

  if (!currentAccount) return null;

  return (
    <div className='flex flex-col gap-4 font-text'>
      <PropertyGroup>
        <ReportingCurrencyRow />
        <MonthStartRow saved={currentAccount.monthStartDay} />
        <TimeZoneRow timeZone={currentAccount.timeZone} />
      </PropertyGroup>
      <PropertyGroup>
        <AiCategorizationSetting />
      </PropertyGroup>
      <ThemeSwitcher />
      <PropertyGroup>
        <HideAmountsSetting />
        <VibrationSetting />
      </PropertyGroup>
      <InstallSetting />
    </div>
  );
}
