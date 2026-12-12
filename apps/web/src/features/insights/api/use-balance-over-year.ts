import {useGetBankBalanceTrend} from '@/features/dashboard/api/use-get-bank-balance-trend';
import {historyFrom} from '@/features/dashboard/utils/history';
import {toCents} from '@/features/dashboard/utils/money';
import {monthDates, shiftMonth} from '@/features/dashboard/utils/month';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

export type BalanceOverYear = {
  currency: string | null;
  /** The month's end, or today while it runs, with its balance, null when unknown; null for a month not read. */
  latest: {end: string; cents: number | null} | null;
  /** The last month end at least 12 months before the newest day it is known for; null without one. */
  yearBefore: {end: string; cents: number} | null;
  /** The known month ends from then up to that day, oldest first. */
  points: {end: string; cents: number}[];
};

/**
 * The combined balance at the end of `month`, or today while it runs, and over the 12 months up to it, or up to `known`,
 * the newest day an account's balance is known for, when that comes first; `balance` is undefined while it loads.
 */
export function useBalanceOverYear(month: string, today: string, known: string | null) {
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
  const until = known !== null && known < today ? known : today;
  const last = until < `${month}-01` ? until.slice(0, 7) : month;
  const ended = monthDates(last).to <= until;
  const before = shiftMonth(last, ended ? -12 : -13);
  const points = shown
    ? balanceTrend.periods.flatMap(({start, end, total}) => {
        const at = start.slice(0, 7);
        return total === null || at < before || at > last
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
        yearBefore: points.find((point) => point.month === before) ?? null,
        points,
      }
    : undefined;
  return {balance, isError: !balance && isError, error, refetch};
}
