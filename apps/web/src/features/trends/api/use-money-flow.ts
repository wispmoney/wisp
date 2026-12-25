import {shownFailure} from '@/components/shared/load-failure';
import {useGetBankTransactionBreakdown} from '@/features/banking/api/use-get-bank-transaction-breakdown';
import {toCents} from '@/utils/money';

import {buildMoneyFlow} from '../utils/money-flow';
import type {SpendingPeriod} from '../utils/spending-period';
import {useFiguresAccepted} from './use-figures-accepted';

export function useMoneyFlow({interval, start, end}: SpendingPeriod, today: string) {
  const sources = useGetBankTransactionBreakdown(interval, 'source', start, end, today);
  const categories = useGetBankTransactionBreakdown(interval, 'category', start, end, today);
  const accepted = useFiguresAccepted();
  const currency = sources.breakdown?.baseCurrency ?? null;
  const shown =
    sources.breakdown &&
    categories.breakdown &&
    categories.breakdown.baseCurrency === currency &&
    accepted({hasData: categories.breakdown.periods.some(({total}) => total !== null), currency});
  const income = sources.breakdown?.periods.find((period) => period.start === start);
  const spending = categories.breakdown?.periods.find((period) => period.start === start);
  const flow = shown
    ? buildMoneyFlow({
        income: toCents(income?.total ?? '0'),
        spending: toCents(spending?.total ?? '0'),
        sources: income?.parts ?? [],
        categories: spending?.parts ?? [],
      })
    : undefined;
  const failed = [sources, categories].filter((query) => query.isError);
  return {
    flow,
    currency,
    isError: flow === undefined && failed.length > 0,
    error: shownFailure(failed.map((query) => query.error)),
    refetch: () => Promise.all(failed.map((query) => query.refetch())),
  };
}
