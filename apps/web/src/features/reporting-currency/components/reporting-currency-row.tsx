import {rateLimitDescription} from '@/components/shared/load-failure';
import {TextBone} from '@/features/dashboard/components/loading';
import {SettingsRow, SettingsRowButton} from '@/features/settings/components/settings-group';

import {useReportingCurrency} from '../api/use-reporting-currency';
import {ReportingCurrencyDialog} from './reporting-currency-dialog';

export function ReportingCurrencyRow() {
  const {data: settings, isError, error} = useReportingCurrency();
  if (!settings) {
    return (
      <SettingsRow
        label='Main currency'
        value={
          isError ? (
            ["Couldn't load", rateLimitDescription(error)].filter(Boolean).join('. ')
          ) : (
            <TextBone className='w-[8em]' />
          )
        }
      />
    );
  }
  return (
    <ReportingCurrencyDialog
      settings={settings}
      trigger={
        <SettingsRowButton
          id='setting-main-currency'
          label='Main currency'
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
