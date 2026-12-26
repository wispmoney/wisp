import type {BankTransaction} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {CommitButton} from '@/components/shared/commit-button';

import {useIsWritingTransaction} from '../api/transaction-writes';
import {DRAFT_FAILURE, type DraftKind} from '../utils/unsaved-draft';
import {FindOrAddTag} from './find-or-add-tag';

export function SaveDraft({
  kind,
  transactionId,
  changed,
  failed,
  onSave,
}: {
  kind: DraftKind;
  transactionId: BankTransaction['id'];
  changed: boolean;
  failed: boolean;
  onSave: () => void;
}) {
  return (
    <CommitButton
      busy={useIsWritingTransaction(kind, transactionId)}
      disabled={!changed}
      failure={failed ? DRAFT_FAILURE[kind] : null}
      onClick={onSave}
    >
      {failed ? "Couldn't save · Try again" : `Save ${kind}`}
    </CommitButton>
  );
}

export type TagsEdit = (draft: string[] | null) => string[];

export function TagsDraft({
  draft,
  saved,
  onEdit,
  isShown,
}: {
  draft: string[] | null;
  saved: string[];
  onEdit: (edit: TagsEdit) => void;
  isShown: () => boolean;
}) {
  return (
    <FindOrAddTag
      multiple
      value={draft ?? saved}
      onValueChange={(ids) => onEdit(() => ids)}
      onCreated={({id}) => onEdit((current) => [...(current ?? saved), id])}
      isShown={isShown}
      onUnseenFailure={(name, message) => notice.failure(message, {description: name})}
    />
  );
}
