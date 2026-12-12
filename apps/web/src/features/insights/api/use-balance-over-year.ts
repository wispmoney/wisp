import {useGetBankBalanceTrend} from '@/features/dashboard/api/use-get-bank-balance-trend';
import {toCents} from '@/features/dashboard/utils/money';
import {shiftMonth} from '@/features/dashboard/utils/month';
import {historyFrom} from '@/features/dashboard/utils/overview';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

export type BalanceOverYear = {
  currency: string | null;
  /** The month's end, or today while it runs, with its balance, null when unknown; null for a month not read. */
  latest: {end: string; cents: number | null} | null;
  /** The end of the same month a year earlier; null without a balance then. */
  yearBefore: {end: string; cents: number} | null;
  /** The known month ends from a year earlier, oldest first. */
  points: number[];
};

/** The combined balance at the end of `month` and over the 12 months up to it; `balance` is undefined while it loads. */
export function useBalanceOverYear(month: string, today: string) {
  const {balanceTrend, isPlaceholderData, isError, error, refetch} = useGetBankBalanceTrend(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useFiguresCurrencyAccepted();
  const shown =
    balanceTrend &&
    !isPlaceholderData &&
    (balanceTrend.periods.length === 0 || accepted(balanceTrend.baseCurrency));
  const before = shiftMonth(month, -12);
  const latest = shown && balanceTrend.periods.find(({start}) => start.startsWith(month));
  const known = shown
    ? balanceTrend.periods.flatMap(({start, end, total}) => {
        const at = start.slice(0, 7);
        return total === null || at < before || at > month
          ? []
          : [{month: at, end, cents: toCents(total)}];
      })
    : [];
  const balance: BalanceOverYear | undefined = shown
    ? {
        currency: balanceTrend.baseCurrency,
        latest: latest
          ? {end: latest.end, cents: latest.total === null ? null : toCents(latest.total)}
          : null,
        yearBefore: known.find((point) => point.month === before) ?? null,
        points: known.map(({cents}) => cents),
      }
    : undefined;
  return {balance, isError: !balance && isError, error, refetch};
}
