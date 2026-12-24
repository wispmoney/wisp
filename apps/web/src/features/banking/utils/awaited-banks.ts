import type {DataCoverageAccount, ReportScope} from '@wisp/contracts';

import type {FittingTexts} from '@/components/core/fitting-text';

import type {MonthItem} from './recurring-month';

type Awaited = Pick<MonthItem, 'kind' | 'date'> & {
  series: Pick<MonthItem['series'], 'bankAccountId'>;
};

export function awaitedBanks(
  {kind, date, series: {bankAccountId}}: Awaited,
  {
    today,
    covered,
    heldBackBy,
    bankOf,
  }: {
    today: string;
    covered: readonly Pick<DataCoverageAccount, 'bankAccountId' | 'coveredThrough'>[];
    heldBackBy: ReportScope['heldBackBy'];
    bankOf: (bankAccountId: string) => string | undefined;
  },
): string[] {
  if (kind !== 'coming' || date >= today) return [];
  const own = covered.find((account) => account.bankAccountId === bankAccountId);
  if (!own) return [];
  const isOwnBehind = own.coveredThrough === null || own.coveredThrough < date;
  const behind = isOwnBehind ? [own] : heldBackBy;
  const banks = behind.map((account) => bankOf(account.bankAccountId));
  return banks.every((bank) => bank !== undefined) ? [...new Set(banks)] : [];
}

export function noDataYet(banks: readonly string[]): FittingTexts {
  const counted = `No data yet from ${banks.length} banks`;
  if (banks.length > 2) return [counted];
  const named = `No data yet from ${banks.join(' and ')}`;
  return banks.length === 2 ? [named, counted] : [named];
}
