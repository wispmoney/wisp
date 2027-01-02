import {useCloseCurrencyNote} from '../api/use-close-currency-note';
import {asksForCurrency, useReportingCurrency} from '../api/use-reporting-currency';

export function useCurrencyNote() {
  const {data: settings} = useReportingCurrency();
  const {closedHere, close} = useCloseCurrencyNote();
  if (!settings?.currency || asksForCurrency(settings)) return undefined;
  const {currency, connectedCurrencies, noteClosedFor} = settings;
  if (!connectedCurrencies.some((connected) => connected !== currency)) return undefined;
  if (noteClosedFor === currency || closedHere.includes(currency)) return undefined;
  return {currency, close: () => close(currency)};
}
