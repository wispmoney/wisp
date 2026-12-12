import {toast} from 'sonner';

import {rateLimitDescription} from '@/components/shared/load-failure';
import {PropertyRow} from '@/components/shared/property-list';
import {Bone} from '@/features/dashboard/components/loading';
import {SettingsPickerRow} from '@/features/settings/components/settings-picker-row';
import {wasToasted} from '@/utils/api';

import {
  CURRENCY_SAVE_FAILED,
  useChooseReportingCurrency,
} from '../api/use-choose-reporting-currency';
import {useReportingCurrency} from '../api/use-reporting-currency';
import {CurrencyList} from './currency-list';

export function ReportingCurrencyRow() {
  const {data: settings, isError, error} = useReportingCurrency();
  const {choose, isPending} = useChooseReportingCurrency();
  if (!settings) {
    return (
      <PropertyRow id='setting-main-currency' label='Main currency'>
        {isError ? (
          <span className='text-body-small text-muted-foreground'>
            {["Couldn't load", rateLimitDescription(error)].filter(Boolean).join('. ')}
          </span>
        ) : (
          <Bone className='-ml-3.25 h-8 w-[calc(100%+--spacing(3.25))] rounded-md max-sm:h-11 pointer-coarse:h-11' />
        )}
      </PropertyRow>
    );
  }
  // A currency Wisp can't convert into any more is no choice, so nothing is marked current then.
  const current = settings.currencyUnavailable ? null : settings.currency;
  const pick = async (currency: string) => {
    // Choosing the current currency again only confirms one Wisp suggested.
    if (currency === current && settings.confirmed) return;
    try {
      await choose(currency);
    } catch (error) {
      if (!wasToasted(error)) toast.error(CURRENCY_SAVE_FAILED);
    }
  };
  return (
    <SettingsPickerRow
      id='setting-main-currency'
      label='Main currency'
      value={
        <span data-testid='account-reporting-currency'>
          {settings.currency ?? 'Not chosen yet'}
          {settings.recalculating && ' · Recalculating totals…'}
        </span>
      }
      saving={isPending}
      description='Totals and charts add up amounts in this currency. Each account and transaction stays in its own currency.'
      data-testid='edit-reporting-currency-button'
    >
      {(close) => (
        <CurrencyList
          searchClassName='-mx-3'
          settings={settings}
          value={current}
          onSelect={(currency) => {
            close();
            void pick(currency);
          }}
        />
      )}
    </SettingsPickerRow>
  );
}
