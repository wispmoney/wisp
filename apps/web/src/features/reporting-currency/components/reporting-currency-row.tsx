import {rateLimitDescription} from '@/components/shared/load-failure';
import {PropertyRow} from '@/components/shared/property-list';
import {TextBone} from '@/features/dashboard/components/loading';
import {ChangeRow} from '@/features/settings/components/change-row';
import {useSettingsForm} from '@/features/settings/components/use-settings-form';

import {useReportingCurrency} from '../api/use-reporting-currency';
import {ReportingCurrencyForm} from './reporting-currency-form';

export function ReportingCurrencyRow() {
  const {data: settings, isError, error} = useReportingCurrency();
  const form = useSettingsForm();
  if (!settings) {
    return (
      <PropertyRow id='setting-main-currency' label='Main currency'>
        {isError ? (
          <span className='text-body-small text-muted-foreground'>
            {["Couldn't load", rateLimitDescription(error)].filter(Boolean).join('. ')}
          </span>
        ) : (
          <TextBone className='w-[8em]' />
        )}
      </PropertyRow>
    );
  }
  return (
    <ChangeRow
      id='setting-main-currency'
      label='Main currency'
      data-testid='edit-reporting-currency-button'
      onChange={(event) =>
        form.open(
          {title: 'Main currency', content: <ReportingCurrencyForm settings={settings} />},
          event.currentTarget,
        )
      }
    >
      <span data-testid='account-reporting-currency'>
        {settings.currency ?? 'Not chosen yet'}
        {settings.recalculating && ' · Recalculating totals…'}
      </span>
    </ChangeRow>
  );
}
