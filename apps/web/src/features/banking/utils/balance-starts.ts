import type {DataCoverageAccount, ReportScope} from '@wisp/contracts';

type AccountStarts = ReportScope['newAccounts'];

// apps/web/docs/frontend-conventions.md, "Balance readings": an added account is named unless it started at zero or first.
export function balanceStarts(
  accounts: readonly Pick<DataCoverageAccount, 'bankAccountId' | 'balance'>[],
  chosen?: string[],
): AccountStarts {
  const counted = accounts.flatMap(({bankAccountId, balance}) =>
    balance && (!chosen || chosen.includes(bankAccountId)) ? [{bankAccountId, ...balance}] : [],
  );
  const [first = ''] = counted.map(({from}) => from).sort();
  return counted
    .filter(({from, opensWithMoney}) => opensWithMoney && from > first)
    .map(({bankAccountId, from}) => ({bankAccountId, coveredFrom: from}))
    .sort((one, other) => one.coveredFrom.localeCompare(other.coveredFrom));
}

export const startedIn = (starts: AccountStarts, {start, end}: {start: string; end: string}) =>
  starts.filter(({coveredFrom}) => start < coveredFrom && coveredFrom <= end);
