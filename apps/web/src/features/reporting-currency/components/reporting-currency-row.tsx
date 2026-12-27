import {notice} from '@/components/core/notice';
import {CurrencyList} from '@/components/shared/currency-list';
import {rateLimitDescription} from '@/components/shared/load-failure';
import {Bone} from '@/components/shared/loading';
import {PropertyRow} from '@/components/shared/property-list';
import {SettingsPickerRow} from '@/components/shared/settings-picker-row';
import {wasToasted} from '@/utils/api';

import {
  CURRENCY_SAVE_FAILED,
  useChooseReportingCurrency,
} from '../api/use-choose-reporting-currency';
import {useReportingCurrency} from '../api/use-reporting-currency';
import {MAIN_CURRENCY_ROW, useLandsHere} from '../hooks/use-lands-here';

export function ReportingCurrencyRow() {
  const {data} = useReportingCurrency();
  return (
    <div ref={useLandsHere(MAIN_CURRENCY_ROW, data !== undefined)} className='contents'>
      <CurrencyRow />
    </div>
  );
}

function CurrencyRow() {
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
  const current = settings.currencyUnavailable ? null : settings.currency;
  const pick = async (currency: string) => {
    if (currency === current && settings.confirmed) return;
    try {
      await choose(currency);
    } catch (error) {
      if (!wasToasted(error)) notice.failure(CURRENCY_SAVE_FAILED);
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
