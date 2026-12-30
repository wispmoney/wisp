import type {PeriodInterval, ReportScope} from '@wisp/contracts';

export const reportScope = (
  from: string | null,
  through: string | null,
  bankAccountIds: string[] = [],
): ReportScope => ({
  bankAccountIds,
  from,
  through,
  heldBackBy: [],
  outOfDate: [],
  newAccounts: [],
  laterAccounts: [],
  missingDays: [],
});

export const askedPeriod = (query: URLSearchParams) => ({
  interval: (query.get('scope[interval]') ?? query.get('interval') ?? 'month') as Exclude<
    PeriodInterval,
    'custom'
  >,
  period: query.get('scope[period]') ?? query.get('period') ?? '',
});

export const asksForAllAccounts = (query: URLSearchParams) => !query.has('scope[bankAccountIds][]');
