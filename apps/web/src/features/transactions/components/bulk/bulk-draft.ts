import type {
  BankTransaction,
  BankTransactionBulkSelection,
  BankTransactionCategory,
  Tag,
} from '@wisp/contracts';

export type BulkStep = 'category' | 'review' | 'tags' | 'totals';

export type BulkPicks = {
  selection: BankTransactionBulkSelection;
  selected: number;
  rows: BankTransaction[];
};

export type BulkDraft = BulkPicks & {
  step: BulkStep;
  category: BankTransactionCategory | null;
  includesSimilar: boolean;
  tag: Tag | null;
  leaveOut: boolean;
};

const knowsEveryRow = ({rows, selected}: BulkPicks) => rows.length === selected;

export const allLeftOut = (picks: BulkPicks) =>
  knowsEveryRow(picks) && picks.rows.length > 0 && picks.rows.every((row) => row.leftOutOfTotals);

export const mayDifferInTotals = (picks: BulkPicks) =>
  !allLeftOut(picks) &&
  (!knowsEveryRow(picks) || picks.rows.some(({leftOutOfTotals}) => leftOutOfTotals));

export const alreadyTagged = (picks: BulkPicks, tag: Tag) =>
  knowsEveryRow(picks)
    ? picks.rows.filter(({tags}) => tags.some(({id}) => id === tag.id)).length
    : 0;

export const newDraft = (picks: BulkPicks, step: BulkStep): BulkDraft => ({
  ...picks,
  step,
  category: null,
  includesSimilar: false,
  tag: null,
  leaveOut: !allLeftOut(picks),
});
