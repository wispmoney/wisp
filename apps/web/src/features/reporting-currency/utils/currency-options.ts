import type {ReportingCurrency} from '@wisp/contracts';

import {currencyLabel} from '@/utils/currency-names';

export function currencyOptions({
  options,
  connectedCurrencies,
}: Pick<ReportingCurrency, 'options' | 'connectedCurrencies'>) {
  const own = options.filter((code) => connectedCurrencies.includes(code));
  const other = options.filter((code) => !own.includes(code));
  const inGroup = (group: string, codes: string[]) =>
    codes.map((code) => ({value: code, label: currencyLabel(code), group}));
  return [
    ...inGroup('Your accounts', own),
    ...inGroup(own.length > 0 ? 'Other currencies' : 'All currencies', other),
  ];
}
