import type {QueryClient} from '@tanstack/react-query';
import type {
  BankTransactionBulkCategoryUpdate,
  BankTransactionBulkLeftOutOfTotalsUpdate,
  BankTransactionBulkSelection,
  BankTransactionBulkTagUpdate,
  BankTransactionCategory,
  BankTransactionCategoryFollowUp,
  BankTransactionUndoResult,
  Tag,
} from '@wisp/contracts';

import {invalidateBankDerivedData} from '@/features/banking/api/invalidate-bank-derived-data';
import type {TransactionWrite} from '@/features/banking/api/transaction-writes';
import {NO_CHANGES} from '@/features/banking/api/use-correction-attempt';
import {refreshTagged} from '@/features/banking/api/use-notes-and-tags';
import {formatBankTransactionCategory} from '@/features/banking/utils/formatters';

import {similarLeftAsIs, transactionCount} from './lines';

export type BulkEdit = {selection: BankTransactionBulkSelection; selected: number} & (
  | {
      kind: 'category';
      category: BankTransactionCategory;
      followUps: BankTransactionCategoryFollowUp[];
    }
  | {kind: 'tags'; tag: Tag}
  | {kind: 'totals'; leftOutOfTotals: boolean}
);

type BulkRequest = Pick<TransactionWrite<unknown>, 'ids'> & {
  path: string;
  body: object;
  refresh: (queryClient: QueryClient) => Promise<unknown>;
};

export function bulkRequest(edit: BulkEdit): BulkRequest {
  const {selection} = edit;
  const picked = selection.transactionIds ?? 'any';
  switch (edit.kind) {
    case 'category':
      return {
        path: '/bank-transactions/bulk-category',
        body: {
          ...selection,
          category: edit.category,
          followUps: edit.followUps,
        } satisfies BankTransactionBulkCategoryUpdate,
        ids: edit.followUps.length === 0 ? picked : 'any',
        refresh: invalidateBankDerivedData,
      };
    case 'tags':
      return {
        path: '/bank-transactions/bulk-tag',
        body: {...selection, tagId: edit.tag.id} satisfies BankTransactionBulkTagUpdate,
        ids: picked,
        refresh: refreshTagged,
      };
    case 'totals':
      return {
        path: '/bank-transactions/bulk-left-out-of-totals',
        body: {
          ...selection,
          leftOutOfTotals: edit.leftOutOfTotals,
        } satisfies BankTransactionBulkLeftOutOfTotalsUpdate,
        ids: picked,
        refresh: invalidateBankDerivedData,
      };
  }
}

export const bulkOutcome = (edit: BulkEdit, updated: number, leftAsIs: number) =>
  leftAsIs > 0
    ? `${bulkChange(edit, updated)}. ${similarLeftAsIs(leftAsIs)}`
    : bulkChange(edit, updated);

function bulkChange(edit: BulkEdit, updated: number) {
  if (updated === 0) return NO_CHANGES;
  const changed = transactionCount(updated);
  switch (edit.kind) {
    case 'category':
      return `${changed} changed to ${formatBankTransactionCategory(edit.category)}`;
    case 'tags':
      return `${changed} tagged with ${edit.tag.name}`;
    case 'totals':
      return edit.leftOutOfTotals
        ? `${changed} left out of totals`
        : `${changed} counted in totals again`;
  }
}

export function undoOutcome({restored, skipped}: BankTransactionUndoResult) {
  if (skipped === 0) return 'Change undone';
  return restored === 0
    ? `Nothing undone. ${transactionCount(skipped)} changed since.`
    : `Undone, except ${transactionCount(skipped)} that changed since.`;
}
