import type {BankTransaction} from '@wisp/contracts';

import {notice} from '@/components/core/notice';

import {resolveBankTransactionDisplayTitle} from './formatters';

export type DraftKind = 'note' | 'tags';

export const DRAFT_FAILURE = {
  note: "Couldn't save the note.",
  tags: "Couldn't save the tags.",
} as const;

const MAKE_AGAIN = {note: 'Write it again.', tags: 'Choose them again.'} as const;

export function noticeUnsaved(
  kind: DraftKind,
  transaction: BankTransaction,
  {isKept = false}: {isKept?: boolean} = {},
) {
  return notice.failure(`${DRAFT_FAILURE[kind]} ${isKept ? 'Try again.' : MAKE_AGAIN[kind]}`, {
    description: resolveBankTransactionDisplayTitle(transaction),
  });
}
