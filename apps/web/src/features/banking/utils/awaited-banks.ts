import type {DataCoverageAccount, ReportScope} from '@wisp/contracts';

import type {FittingTexts} from '@/components/core/fitting-text';
import {countLabel} from '@/utils/count-label';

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

const NO_DATA_YET = 'No data yet';
const LEAST_OF_NAME = 4;

export function noDataYet(banks: readonly string[]): FittingTexts {
  const from = (whom: string) => `${NO_DATA_YET} from ${whom}`;
  const short = {text: NO_DATA_YET};
  const counted = {text: from(countLabel(banks.length, 'bank'))};
  if (banks.length > 2) return [counted, short];
  if (banks.length === 2) return [{text: from(banks.join(' and '))}, counted, short];
  const [bank] = banks;
  if (!bank) return [short];
  const isLong = bank.length > LEAST_OF_NAME;
  return [
    {text: from(bank), ...(isLong && {cutAt: `${from(bank.slice(0, LEAST_OF_NAME))}…`})},
    short,
  ];
}
