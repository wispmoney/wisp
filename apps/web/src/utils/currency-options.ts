import type {ReportingCurrency} from '@wisp/contracts';

import {currencyName} from './currency-names';

export function currencyOptions({
  options,
  connectedCurrencies,
}: Pick<ReportingCurrency, 'options' | 'connectedCurrencies'>) {
  const own = options.filter((code) => connectedCurrencies.includes(code));
  const other = options.filter((code) => !own.includes(code));
  const inGroup = (group: string, codes: string[]) =>
    codes.map((code) => {
      const name = currencyName(code);
      return {value: code, label: code, group, ...(name !== code && {note: name, keywords: name})};
    });
  return [
    ...inGroup('Your accounts', own),
    ...inGroup(own.length > 0 ? 'Other currencies' : 'All currencies', other),
  ];
}
