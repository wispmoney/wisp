import {useQuery} from '@tanstack/react-query';

import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useHeldBankConnections} from '@/features/banking/api/use-held-bank-connections';
import {spendingQueryOptions} from '@/features/banking/api/use-spending-reading';
import {useCalendar} from '@/features/banking/hooks/use-calendar';
import {type EmptyPeriod, emptyPeriod} from '@/features/banking/utils/empty-period';
import {shownPeriod} from '@/features/banking/utils/shown-period';

import {listedDays} from '../utils/listed-days';

type Asked = {
  dates: {from?: string; to?: string} | undefined;
  accounts: string[] | undefined;
  isAsked: boolean;
};

export function useDatesWithoutData({dates, accounts, isAsked}: Asked): {
  isReading: boolean;
  empty: EmptyPeriod | null;
} {
  const calendar = useCalendar();
  const {today} = calendar;
  const {from = '', to: until = today} = dates ?? {};
  const to = until > today ? today : until;
  const asked = shownPeriod({interval: 'custom', period: from || to, to}, calendar);
  const isOn = isAsked && dates !== undefined;
  const isReportable = asked.start === (from || to) && asked.end === to;
  const connections = useHeldBankConnections();
  const every = connections.bankConnections?.flatMap(({bankAccounts}) => bankAccounts);
  const listed = accounts ?? every?.map(({id}) => id);
  const hasHidden = every?.some(({id, isHidden}) => isHidden && listed?.includes(id));
  const isShown = isOn && every !== undefined && !hasHidden;
  const coverage = useQuery({...dataCoverageQueryOptions(today), enabled: isShown});
  const report = useQuery({
    ...spendingQueryOptions(today, {accounts, period: asked.query}),
    enabled: isShown && isReportable,
  });
  const reads = [coverage, report];
  if (isOn && (connections.isPending || (isShown && reads.some(({isLoading}) => isLoading))))
    return {isReading: true, empty: null};
  if (!isShown || !listed || !coverage.data) return {isReading: false, empty: null};
  const days = listedDays(
    {from, to},
    listed,
    coverage.data,
    isReportable ? report.data : undefined,
  );
  const empty = emptyPeriod(days, {start: from, end: to, interval: 'custom'}, calendar, {
    arrival: 'none',
  });
  return {isReading: false, empty: empty?.goTo ? empty : null};
}
