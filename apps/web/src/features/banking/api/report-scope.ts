import type {QueryClient} from '@tanstack/react-query';
import type {
  Account,
  BalanceTrendInterval,
  PeriodInterval,
  ReportPeriodQuery,
  ReportScope,
  ReportScopeQuery,
} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api} from '@/utils/api';

import {periodAround} from '../utils/report-period';

export type ReportChoice = {
  accounts: string[] | undefined;
  period: ReportPeriodQuery | undefined;
};

export function scopeParams({accounts, period}: ReportChoice) {
  const params = new URLSearchParams({
    'scope[countThrough]': 'commonCoveredDay' satisfies ReportScopeQuery['countThrough'],
  });
  for (const id of accounts ?? []) params.append('scope[bankAccountIds][]', id);
  for (const [field, value] of Object.entries(period ?? {})) params.set(`scope[${field}]`, value);
  return params;
}

export const scopedPath = (
  path: string,
  asOf: string,
  choice: ReportChoice,
  more: Record<string, string> & {interval?: BalanceTrendInterval} = {},
) => `${path}?${new URLSearchParams({asOf, ...more})}&${scopeParams(choice)}`;

type Scoped = {scope: Pick<ReportScope, 'from'>; periods?: readonly {start: string}[]};
type Interval = BalanceTrendInterval | PeriodInterval;

export function fitsMonthStart(
  {scope: {from}, periods = []}: Scoped,
  {period, listed}: {period?: Interval; listed?: Interval},
  startDay: number,
) {
  const starts = (interval: Interval, date: string) =>
    interval === 'custom' ||
    interval === 'day' ||
    periodAround(interval, date, startDay).from === date;
  const isCut = (index: number, start: string) => index === 0 && !!period && start === from;
  return (
    (from === null || starts(period ?? listed ?? 'month', from)) &&
    (!listed || periods.every(({start}, index) => isCut(index, start) || starts(listed, start)))
  );
}

// apps/web/docs/frontend-conventions.md, "Query caches": an answer for a month that starts on another day than the
// known one waits for the account to be read again.
export async function readScoped<Answer extends Scoped>(
  client: QueryClient,
  ...[path, asOf, choice, more]: Parameters<typeof scopedPath>
) {
  const answer = await api.get<Answer>(scopedPath(path, asOf, choice, more));
  const fits = () => {
    const account = client.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
    const intervals = {period: choice.period?.interval, listed: more?.interval};
    return !account || fitsMonthStart(answer, intervals, account.monthStartDay);
  };
  if (fits()) return answer;
  await client.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
  if (fits()) return answer;
  throw new Error('The figures and the account name different month starts');
}
