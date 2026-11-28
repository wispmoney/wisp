import {TextBone} from '@/features/dashboard/components/loading';
import {SettingsRow, SettingsRowButton} from '@/features/settings/components/settings-group';

import {useReportingCurrency} from '../api/use-reporting-currency';
import {ReportingCurrencyDialog} from './reporting-currency-dialog';

/** The Settings row for the currency totals use: it opens the picker once the setting has loaded. */
export function ReportingCurrencyRow() {
  const {data: settings, isError} = useReportingCurrency();
  if (!settings) {
    return (
      <SettingsRow
        label='Reporting currency'
        value={isError ? "Couldn't load" : <TextBone className='w-[8em]' />}
      />
    );
  }
  return (
    <ReportingCurrencyDialog
      settings={settings}
      trigger={
        <SettingsRowButton
          label='Reporting currency'
          value={
            <span data-testid='account-reporting-currency'>
              {settings.currency ?? 'Not chosen yet'}
              {settings.recalculating && ' · Recalculating totals…'}
            </span>
          }
          data-testid='edit-reporting-currency-button'
        />
      }
    />
  );
}
