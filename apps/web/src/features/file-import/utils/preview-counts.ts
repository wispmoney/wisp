import type {BankImportPreviewCounts} from '@wisp/contracts';

import {formatCount, plural} from './import-format';

const LABELS = [
  ['rowsAdded', 'New'],
  ['rowsAlreadyPresent', 'Already in Wisp'],
  ['rowsDoubtful', 'Possible duplicates'],
  ['rowsNotInBank', "Not in bank's records"],
] as const satisfies readonly (readonly [keyof BankImportPreviewCounts, string])[];

export const countsIn = (counts: BankImportPreviewCounts) =>
  LABELS.flatMap(([field, label]) => (counts[field] > 0 ? [{label, count: counts[field]}] : []));

export const totalIn = (counts: BankImportPreviewCounts) =>
  LABELS.reduce((total, [field]) => total + counts[field], 0);

export function countWords(counts: BankImportPreviewCounts) {
  const shown = countsIn(counts);
  if (shown.length < 2) return plural(totalIn(counts), 'transaction');
  return shown
    .map(({label, count}) => `${formatCount(count)} ${label[0].toLowerCase()}${label.slice(1)}`)
    .join(' · ');
}

export const hasNothingNew = (counts: BankImportPreviewCounts) =>
  countsIn(counts).every(({label}) => label === 'Already in Wisp');
