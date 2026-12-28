import {useState} from 'react';

import {useCurrentAccountId} from '@/hooks/use-current-account';

import {asksForCurrency, useReportingCurrency} from '../api/use-reporting-currency';
import {closeCurrencyNote, closedCurrencyNote} from '../utils/currency-note';

export function useCurrencyNote() {
  const {data: settings} = useReportingCurrency();
  const accountId = useCurrentAccountId();
  const [closedHere, setClosedHere] = useState<string>();
  if (!accountId || !settings?.currency || asksForCurrency(settings)) return undefined;
  const {currency, connectedCurrencies} = settings;
  if (!connectedCurrencies.some((connected) => connected !== currency)) return undefined;
  if (closedHere === currency || closedCurrencyNote(accountId) === currency) return undefined;
  const close = () => {
    closeCurrencyNote(accountId, currency);
    setClosedHere(currency);
  };
  return {currency, close};
}
