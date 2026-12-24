import type {
  BankTransactionFilterKey,
  FilterLabel,
} from '../hooks/use-bank-transaction-filter-labels';

const ORDER: BankTransactionFilterKey[] = [
  'date',
  'merchantGroup',
  'categories',
  'amount',
  'bankAccountIds',
  'cashFlows',
  'tagIds',
  'categorySources',
  'uncategorized',
  'waiting',
  'categoryStatuses',
  'baseAmount',
  'recurringSeriesKey',
  'incomeSource',
];

export const SORT_BY = 'Sort by';

export const NAMES: Partial<Record<Chip['key'], string>> = {
  uncategorized: 'uncategorized',
  waiting: 'waiting',
  categoryStatuses: 'categorization',
  baseAmount: 'totals',
  recurringSeriesKey: 'recurring payment',
  incomeSource: 'income source',
  sort: SORT_BY.toLowerCase(),
};

export type Chip = {key: BankTransactionFilterKey | 'sort'; label: string; full: string};

export function chipsOf(labels: FilterLabel[], sortChip: string | null): Chip[] {
  const chips: Chip[] = ORDER.flatMap((key) => {
    const found = labels.find((label) => label.key === key);
    return found ? [{key, label: found.label, full: found.full}] : [];
  });
  return sortChip ? [...chips, {key: 'sort', label: sortChip, full: sortChip}] : chips;
}
