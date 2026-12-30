import {notice} from '@/components/core/notice';
import {PropertyRow} from '@/components/core/property-row';
import {rateLimitDescription} from '@/components/shared/load-failure';
import {SettingsPickerRow} from '@/components/shared/settings-picker-row';
import {wasToasted} from '@/utils/api';
import {currencyOptions} from '@/utils/currency-options';
import {CURRENCY_SEARCH} from '@/utils/currency-search';
import {dotted} from '@/utils/dotted';
import {knowledgeOf} from '@/utils/knowledge';

import {
  CURRENCY_SAVE_FAILED,
  useChooseReportingCurrency,
} from '../api/use-choose-reporting-currency';
import {useReportingCurrency} from '../api/use-reporting-currency';
import {MAIN_CURRENCY_ROW, useLandsHere} from '../hooks/use-lands-here';

const LABEL = 'Main currency';

export function ReportingCurrencyRow() {
  const read = useReportingCurrency();
  const {data: settings, error} = read;
  useLandsHere(MAIN_CURRENCY_ROW, settings !== undefined);
  const {choose, isPending} = useChooseReportingCurrency();
  if (knowledgeOf(read) === 'awaited') return <PropertyRow label={LABEL} loading />;
  if (!settings)
    return (
      <PropertyRow
        label={LABEL}
        value={["Couldn't load", rateLimitDescription(error)].filter(Boolean).join('. ')}
      />
    );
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
      setting={MAIN_CURRENCY_ROW}
      label={LABEL}
      value={dotted([
        settings.currency ?? 'Not chosen yet',
        settings.recalculating && 'Recalculating totals…',
      ])}
      oneLine={settings.recalculating}
      saving={isPending}
      description='Totals and charts add up amounts in this currency. Each account and transaction stays in its own currency.'
      search={CURRENCY_SEARCH}
      items={currencyOptions(settings)}
      chosen={current}
      onChoose={(currency) => void pick(currency)}
    />
  );
}
