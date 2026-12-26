import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction} from '@wisp/contracts';

import {FIELD_LOOK} from '@/components/core/field';
import {TagsDraft} from '@/features/banking/components/transaction-draft';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import type {DraftKind} from '@/features/banking/utils/unsaved-draft';
import {cn} from '@/utils/cn';

import type {Draft, DraftChange} from './transaction-details';

type StepProps = {
  transaction: BankTransaction;
  draft: Draft;
  onChange: (draft: DraftChange) => void;
};

const withoutFailure = (sent: Draft['sent'], kind: DraftKind): Draft['sent'] =>
  sent[kind] === 'failed' ? {...sent, [kind]: 'changed'} : sent;

export function NoteStep({transaction, draft, onChange}: StepProps) {
  const saved = transaction.note ?? '';
  const edit = (value: string) =>
    onChange(({sent}) =>
      value === saved && sent.note !== 'sent'
        ? {note: null, sent: {...sent, note: undefined}}
        : {note: value, sent: withoutFailure(sent, 'note')},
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

export function TagsStep({transaction, draft, isShown, onChange}: StepProps & {isShown: IsShown}) {
  return (
    <TagsDraft
      draft={draft.tags}
      saved={transaction.tags.map(({id}) => id)}
      onEdit={(edit) =>
        onChange(({tags, sent}) => ({tags: edit(tags), sent: withoutFailure(sent, 'tags')}))
      }
      isShown={isShown}
    />
  );
}
