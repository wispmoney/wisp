import type {BankImportPreviewCounts} from '@wisp/contracts';

import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';
import {DOT} from '@/utils/dotted';

import {possibleDuplicates} from './import-format';

const LABELS = [
  ['rowsAdded', 'New'],
  ['rowsAlreadyPresent', 'Already in Wisp'],
  ['rowsDoubtful', 'Possible duplicates'],
  ['rowsNotInBank', 'Not sent by your bank'],
] as const satisfies readonly (readonly [keyof BankImportPreviewCounts, string])[];

export const countsIn = (counts: BankImportPreviewCounts) =>
  LABELS.flatMap(([field, label]) => (counts[field] > 0 ? [{label, count: counts[field]}] : []));

export const totalIn = (counts: BankImportPreviewCounts) =>
  LABELS.reduce((total, [field]) => total + counts[field], 0);

export function countWords(counts: BankImportPreviewCounts) {
  if (countsIn(counts).length < 2) return countLabel(totalIn(counts), 'transaction');
  return LABELS.flatMap(([field, label]) => {
    const count = counts[field];
    if (count === 0) return [];
    if (field === 'rowsDoubtful') return possibleDuplicates(count);
    return `${formatCount(count)} ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  }).join(DOT);
}

export const hasNothingNew = (counts: BankImportPreviewCounts) =>
  totalIn(counts) === counts.rowsAlreadyPresent;
