import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction} from '@wisp/contracts';

import {FIELD_LOOK} from '@/components/core/field';
import {notice} from '@/components/core/notice';
import {CommitButton} from '@/components/shared/commit-button';
import {useIsWritingTransaction} from '@/features/banking/api/transaction-writes';
import {FindOrAddTag} from '@/features/banking/components/find-or-add-tag';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {cn} from '@/utils/cn';

import {DRAFT_FAILURE} from '../../utils/details';
import type {Draft, DraftChange, DraftKind} from './transaction-details';

type StepProps = {
  transaction: BankTransaction;
  draft: Draft;
  onChange: (draft: DraftChange) => void;
};

export function NoteStep({transaction, draft, onChange}: StepProps) {
  const saved = transaction.note ?? '';
  const edit = (value: string) =>
    onChange(({sent}) =>
      value === saved && sent.note !== 'sent'
        ? {note: null, sent: {...sent, note: undefined}}
        : {note: value},
    );
  return (
    <label className='flex flex-col gap-1.5 font-text'>
      <span className='text-field-label text-ink-quiet'>
        Note for {resolveBankTransactionDisplayTitle(transaction)}
      </span>
      <textarea
        rows={4}
        maxLength={BANK_TRANSACTION_NOTE_MAX_LENGTH}
        value={draft.note ?? saved}
        placeholder='What was this for?'
        onChange={(event) => edit(event.target.value)}
        className={cn(
          FIELD_LOOK,
          'min-h-28 w-full resize-none py-2.5 text-field text-ink focus-ring outline-none focus-inside placeholder:text-ink-quiet',
        )}
      />
    </label>
  );
}

export type IsShown = () => boolean;

const COULD_NOT_SAVE = "Couldn't save · Try again";

export function SaveDraft({
  kind,
  transactionId,
  draft,
  onSave,
}: {
  kind: DraftKind;
  transactionId: BankTransaction['id'];
  draft: Draft;
  onSave: () => void;
}) {
  const failed = draft.sent[kind] === 'failed';
  return (
    <CommitButton
      busy={useIsWritingTransaction(kind, transactionId)}
      disabled={draft[kind] === null}
      failure={failed ? DRAFT_FAILURE[kind] : null}
      onClick={onSave}
    >
      {failed ? COULD_NOT_SAVE : `Save ${kind}`}
    </CommitButton>
  );
}

export function TagsStep({transaction, draft, isShown, onChange}: StepProps & {isShown: IsShown}) {
  const saved = transaction.tags.map(({id}) => id);
  return (
    <FindOrAddTag
      multiple
      value={draft.tags ?? saved}
      onValueChange={(tags) => onChange({tags})}
      onCreated={({id}) => onChange((current) => ({tags: [...(current.tags ?? saved), id]}))}
      isShown={isShown}
      onUnseenFailure={(name, message) => notice.failure(message, {description: name})}
    />
  );
}
