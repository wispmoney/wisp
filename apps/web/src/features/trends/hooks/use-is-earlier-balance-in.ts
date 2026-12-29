import {useBalance, useBalanceOn} from '../api/report-reads';
import type {ReportFigures} from '../components/report-frame';
import {balanceAgainst, balanceInterval} from '../utils/balance-days';

export function useIsEarlierBalanceIn(
  {
    today,
    choice,
    period,
    compare,
    calendar,
  }: Pick<ReportFigures, 'today' | 'choice' | 'period' | 'compare' | 'calendar'>,
  isAsked: boolean,
) {
  const {data: known, read} = useBalance(today, choice, balanceInterval(period), isAsked);
  const day = known?.latest && balanceAgainst(period, known.latest.date, compare, calendar).day;
  const {data: earlier, read: earlierRead} = useBalanceOn(today, choice, isAsked ? day : undefined);
  return (
    !isAsked ||
    read.isError ||
    earlierRead.isError ||
    earlier !== undefined ||
    (known !== undefined && !known.latest)
  );
}
