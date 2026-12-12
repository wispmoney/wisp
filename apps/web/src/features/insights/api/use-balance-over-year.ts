import {useGetBankBalanceTrend} from '@/features/dashboard/api/use-get-bank-balance-trend';
import {historyFrom} from '@/features/dashboard/utils/history';
import {toCents} from '@/features/dashboard/utils/money';
import {monthDates, shiftMonth} from '@/features/dashboard/utils/month';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

export type BalanceOverYear = {
  currency: string | null;
  /** The month's end, or today while it runs, with its balance, null when unknown; null for a month not read. */
  latest: {end: string; cents: number | null} | null;
  /** The last month end at least 12 months before; null without a balance then. */
  yearBefore: {end: string; cents: number} | null;
  /** The known month ends from a year earlier, oldest first. */
  points: {end: string; cents: number}[];
};

/** The combined balance at the end of `month`, or today while it runs, and over the 12 months up to it; `balance` is undefined while it loads. */
export function useBalanceOverYear(month: string, today: string) {
  const {balanceTrend, isPlaceholderData, isError, error, refetch} = useGetBankBalanceTrend(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useSettledCurrencyAccepted();
  const shown =
    balanceTrend &&
    !isPlaceholderData &&
    (balanceTrend.periods.length === 0 || accepted(balanceTrend.baseCurrency));
  const latest = shown && balanceTrend.periods.find(({start}) => start.startsWith(month));
  const ended = monthDates(month).to <= today;
  const before = shiftMonth(month, ended ? -12 : -13);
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
        points: known,
      }
    : undefined;
  return {balance, isError: !balance && isError, error, refetch};
}
