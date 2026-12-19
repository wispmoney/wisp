import type {
  BankTransactionFilterKey,
  FilterLabel,
} from '@/hooks/use-bank-transaction-filter-labels';

const ORDER: BankTransactionFilterKey[] = [
  'merchantGroup',
  'bankAccountIds',
  'cashFlows',
  'categories',
  'tagIds',
  'uncategorized',
  'waiting',
  'categorySources',
  'categoryStatuses',
  'baseAmount',
  'recurringSeriesKey',
  'incomeSource',
  'amount',
];

export const NAMES: Partial<Record<Chip['key'], string>> = {
  uncategorized: 'uncategorized',
  waiting: 'waiting',
  categoryStatuses: 'categorization',
  baseAmount: 'totals',
  recurringSeriesKey: 'recurring payment',
  incomeSource: 'income source',
};

export type Chip = {key: BankTransactionFilterKey | 'sort'; label: string};

export function chipsOf(labels: FilterLabel[], sortChip: string | null): Chip[] {
  const chips: Chip[] = ORDER.flatMap((key) => {
    const found = labels.find((label) => label.key === key);
    return found ? [{key, label: found.label}] : [];
  });
  return sortChip ? [...chips, {key: 'sort', label: sortChip}] : chips;
}
