import type {
  BankTransaction,
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkSelection,
  BankTransactionCategory,
  Tag,
} from '@wisp/contracts';

import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';

export type BulkStep = 'category' | 'review' | 'tags' | 'totals';

export type BulkPicks = {
  selection: BankTransactionBulkSelection;
  selected: number;
  matching: number;
  filters: BankTransactionFilterParams | null;
  rows: BankTransaction[];
};

export type BulkDraft = BulkPicks & {
  step: BulkStep;
  category: BankTransactionCategory | null;
  includesSimilar: boolean;
  tag: Tag | null;
  leaveOut: boolean;
  saves: number;
};

export const knowsEveryRow = ({rows, selected}: BulkPicks) => rows.length === selected;

export const allLeftOut = (picks: BulkPicks) =>
  knowsEveryRow(picks) && picks.rows.length > 0 && picks.rows.every((row) => row.leftOutOfTotals);

export const mayDifferInTotals = (picks: BulkPicks) =>
  !allLeftOut(picks) &&
  (!knowsEveryRow(picks) || picks.rows.some(({leftOutOfTotals}) => leftOutOfTotals));

export const taggedRows = ({rows}: BulkPicks, tag: Tag) =>
  rows.filter(({tags}) => tags.some(({id}) => id === tag.id)).length;

export const similarToChange = (
  {includesSimilar}: BulkDraft,
  preview: BankTransactionBulkCategoryPreview | undefined,
) => (includesSimilar && preview ? preview.transactions : []);

export const newDraft = (picks: BulkPicks, step: BulkStep): BulkDraft => ({
  ...picks,
  step,
  category: null,
  includesSimilar: false,
  tag: null,
  leaveOut: !allLeftOut(picks),
  saves: 0,
});
