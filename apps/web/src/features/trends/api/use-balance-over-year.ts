import {useGetBankBalanceTrend} from '@/features/banking/api/use-get-bank-balance-trend';
import {historyFrom} from '@/utils/history';
import {toCents} from '@/utils/money';
import {monthDates, shiftMonth} from '@/utils/month';

import {useFiguresAccepted} from './use-figures-accepted';

export type BalanceOverYear = {
  currency: string | null;
  latest: {end: string; cents: number | null} | null;
  until: string;
  yearBefore: {end: string; cents: number} | null;
  points: {end: string; cents: number}[];
};

export function useBalanceOverYear(month: string, today: string, known: string | null) {
  const {balanceTrend, isPlaceholderData, isError, error, refetch} = useGetBankBalanceTrend(
    'month',
    historyFrom(today),
    today,
    today,
  );
  const accepted = useFiguresAccepted();
  const shown =
    balanceTrend &&
    !isPlaceholderData &&
    accepted({
      hasData: balanceTrend.periods.some(({total}) => total !== null),
      currency: balanceTrend.baseCurrency,
      hasAmounts: balanceTrend.periods.length > 0,
    });
  const latest =
    shown && balanceTrend.periods.filter(({start}) => start.slice(0, 7) <= month).pop();
  const knownUntil = known !== null && known < today ? known : today;
  const until = latest && latest.end < knownUntil ? latest.end : knownUntil;
  const last = until < `${month}-01` ? until.slice(0, 7) : month;
  const ended = monthDates(last).to <= until;
  const before = shiftMonth(last, ended ? -12 : -13);
  const points = shown
    ? balanceTrend.periods.flatMap(({start, end, total, unknownBalances}) => {
        const at = start.slice(0, 7);
        const comparable = !latest || unknownBalances === latest.unknownBalances;
        return total === null || !comparable || at < before || at > last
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
        until,
        yearBefore: points.find((point) => point.month === before) ?? null,
        points,
      }
    : undefined;
  return {balance, isError: !balance && isError, error, refetch};
}
