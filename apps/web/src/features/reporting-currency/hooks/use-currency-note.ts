import {useState} from 'react';

import {useCurrentAccountId} from '@/hooks/use-current-account';
import {readStorage, writeStorage} from '@/utils/storage';

import {asksForCurrency, useReportingCurrency} from '../api/use-reporting-currency';

const closedKey = (accountId: string) => `wisp-currency-note-closed:${accountId}`;

export function useCurrencyNote() {
  const {data: settings} = useReportingCurrency();
  const accountId = useCurrentAccountId();
  const [closedHere, setClosedHere] = useState<string>();
  if (!accountId || !settings?.setupRequired || asksForCurrency(settings)) return undefined;
  const currency = settings.currency!;
  const key = closedKey(accountId);
  if (closedHere === currency || readStorage('local', key) === currency) return undefined;
  const close = () => {
    writeStorage('local', key, currency);
    setClosedHere(currency);
  };
  return {currency, close};
}
