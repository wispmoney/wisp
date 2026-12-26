import type {ReportPeriodQuery, ReportScopeQuery} from '@wisp/contracts';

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

export const scopedRead = (
  path: string,
  asOf: string,
  choice: ReportChoice,
  more: Record<string, string> = {},
) => `${path}?${new URLSearchParams({asOf, ...more})}&${scopeParams(choice)}`;
