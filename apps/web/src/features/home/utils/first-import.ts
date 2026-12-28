import type {BankImportSummary, BankTransactionReviewCounts} from '@wisp/contracts';

import {formatCount} from '@/features/file-import/utils/import-format';

type Summary = Pick<BankImportSummary, 'id' | 'rowsAdded' | 'dateFrom' | 'dateTo'>;

export function togetherOf(imports: readonly Summary[], ids: readonly string[]) {
  const first = imports.filter(({id, rowsAdded}) => ids.includes(id) && rowsAdded > 0);
  const days = first
    .flatMap(({dateFrom, dateTo}) => [dateFrom, dateTo])
    .filter((day) => day !== null);
  days.sort();
  return {
    ids: first.map(({id}) => id),
    rowsAdded: first.reduce((sum, {rowsAdded}) => sum + rowsAdded, 0),
    dateFrom: days[0] ?? null,
    dateTo: days[days.length - 1] ?? null,
  };
}

export const isSortingDone = (
  isOn: boolean | undefined,
  counts: Pick<BankTransactionReviewCounts, 'categorizing' | 'waiting'> | undefined,
) => isOn === true && counts?.categorizing === 0 && counts.waiting === 0;

export function sortedWords(rows: number, sorted: number | undefined) {
  if (!sorted) return '';
  return sorted < rows
    ? `, ${formatCount(sorted)} sorted into categories`
    : ', sorted into categories';
}
