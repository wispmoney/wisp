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

type Scoped = {scope: Pick<ReportScope, 'from'>};

function fitsMonthStart(
  client: QueryClient,
  {scope: {from}}: Scoped,
  interval: BalanceTrendInterval | PeriodInterval,
) {
  const account = client.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
  if (!account || !from || interval === 'custom' || interval === 'day') return true;
  return periodAround(interval, from, account.monthStartDay).from === from;
}

// apps/web/docs/frontend-conventions.md, "Query caches": an answer for a month that starts on another day than the
// known one waits for the account to be read again.
export async function readScoped<Answer extends Scoped>(
  client: QueryClient,
  ...[path, asOf, choice, more]: Parameters<typeof scopedPath>
) {
  const interval = choice.period?.interval ?? more?.interval ?? 'month';
  const answer = await api.get<Answer>(scopedPath(path, asOf, choice, more));
  if (fitsMonthStart(client, answer, interval)) return answer;
  await client.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
  if (fitsMonthStart(client, answer, interval)) return answer;
  throw new Error('The figures and the account name different month starts');
}
