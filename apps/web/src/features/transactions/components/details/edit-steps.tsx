import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {SearchList} from '@/components/core/search-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {useIsWritingTransaction} from '@/features/banking/api/transaction-writes';
import {useUpdateLeftOutOfTotals} from '@/features/banking/api/use-left-out-of-totals';
import {
  tagSaveFailure,
  useCreateTag,
  useGetTags,
  useUpdateNote,
  useUpdateTransactionTags,
} from '@/features/banking/api/use-notes-and-tags';
import {useUpdateBankTransactionOwnTransfer} from '@/features/banking/api/use-update-bank-transaction-own-transfer';
import {TagDot} from '@/features/banking/components/tag-pill';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {useIsOnline} from '@/hooks/use-connection';
import {isReportedElsewhere} from '@/utils/api';

import {toastFailure} from '../../utils/toast-outcome';
import {CommitButton} from './commit-button';
import type {Draft, DraftChange} from './transaction-details';

type StepProps = {
  transaction: BankTransaction;
  draft: Draft;
  onChange: (draft: DraftChange) => void;
};

const QUESTION = 'font-display text-target text-ink';
const HINT = 'text-detail text-ink-quiet';
const FAILURE = 'text-detail text-negative';
const CREATE_FAILURE = "Couldn't create the tag. Try again.";

export function NoteStep({transaction, draft, onChange}: StepProps) {
  return (
    <label className='flex flex-col gap-1.5 font-text'>
      <span className='text-field-label text-ink-quiet'>
        Note for {resolveBankTransactionDisplayTitle(transaction)}
      </span>
      <textarea
        rows={4}
        maxLength={BANK_TRANSACTION_NOTE_MAX_LENGTH}
        value={draft.note ?? transaction.note ?? ''}
        placeholder='What was this for?'
        onChange={(event) => onChange({note: event.target.value})}
        className='min-h-28 w-full resize-none rounded-field bg-surface px-3 py-2.5 text-field text-ink field-ring outline-none placeholder:text-ink-quiet'
      />
    </label>
  );
}

type IsShown = () => boolean;

function SaveButton({
  transaction,
  label,
  failure,
  saving,
  disabled,
  className,
  isShown,
  onSave,
}: {
  transaction: BankTransaction;
  label: string;
  failure: string;
  saving: boolean;
  disabled?: boolean;
  className?: string;
  isShown: IsShown;
  onSave: () => Promise<void>;
}) {
  const [failed, setFailed] = useState(false);
  const save = async () => {
    setFailed(false);
    try {
      await onSave();
    } catch (error) {
      if (isReportedElsewhere(error)) return;
      if (isShown()) setFailed(true);
      else toastFailure(transaction, `${failure} Try again.`);
    }
  };
  return (
    <CommitButton
      className={className}
      busy={saving}
      disabled={disabled}
      failure={failed ? failure : null}
      onClick={() => void save()}
    >
      {failed ? "Couldn't save · Try again" : label}
    </CommitButton>
  );
}

type SaveProps = {
  transaction: BankTransaction;
  draft: Draft;
  isShown: IsShown;
  onSaved: (saved: Draft) => void;
};

export function SaveNote({transaction, draft, isShown, onSaved}: SaveProps) {
  const {updateNote} = useUpdateNote();
  return (
    <SaveButton
      transaction={transaction}
      isShown={isShown}
      label='Save note'
      failure="Couldn't save the note."
      saving={useIsWritingTransaction('note', transaction.id)}
      disabled={draft.note === null}
      onSave={async () => {
        await updateNote({id: transaction.id, note: (draft.note ?? '').trim() || null});
        onSaved(draft);
      }}
    />
  );
}

export function TagsStep({transaction, draft, isShown, onChange}: StepProps & {isShown: IsShown}) {
  const {tags, isError, error, refetch} = useGetTags();
  const {createTag, isPending} = useCreateTag();
  const online = useIsOnline();
  const [query, setQuery] = useState('');
  const [failure, setFailure] = useState<{name: string; text: string} | null>(null);
  const chosen = draft.tags ?? transaction.tags.map(({id}) => id);
  const name = query.trim();
  if (isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load your tags"
        error={error}
        onRetry={() => refetch()}
      />
    );
  const items = (tags ?? [])
    .filter((tag) => tag.name.toLowerCase().includes(name.toLowerCase()))
    .map((tag) => ({value: tag.id, label: tag.name, mark: <TagDot color={tag.color} />}));
  const exists = tags?.some((tag) => tag.name.toLowerCase() === name.toLowerCase());
  const create = async () => {
    setFailure(null);
    try {
      const tag = await createTag({name});
      onChange((current) => ({
        tags: [...(current.tags ?? transaction.tags.map(({id}) => id)), tag.id],
      }));
    } catch (caught) {
      if (isReportedElsewhere(caught)) return;
      const text = tagSaveFailure(caught, CREATE_FAILURE)!;
      if (isShown()) setFailure({name, text});
      else toastFailure(transaction, text);
    }
  };
  const failed = failure?.name === name ? failure.text : null;
  const retry = failed === CREATE_FAILURE;
  return (
    <div className='relative flex flex-col gap-2'>
      <SearchList
        multiple
        label='Find or add a tag'
        items={items}
        empty={name ? 'No tag with this name yet' : 'No tags yet'}
        value={chosen}
        onQueryChange={setQuery}
        onValueChange={(next) => onChange({tags: next})}
      />
      {name && !exists && tags && (
        <Button
          variant='text'
          className='mx-0 self-start'
          icon={<Plus />}
          busy={isPending}
          disabled={!online}
          onClick={() => void create()}
        >
          {retry ? "Couldn't add · Try again" : `Add "${name}"`}
        </Button>
      )}
      {failed && (
        <p role='alert' className={retry ? 'sr-only' : FAILURE}>
          {failed}
        </p>
      )}
    </div>
  );
}

export function SaveTags({transaction, draft, isShown, onSaved}: SaveProps) {
  const {updateTransactionTags} = useUpdateTransactionTags();
  return (
    <SaveButton
      transaction={transaction}
      isShown={isShown}
      label='Save tags'
      failure="Couldn't save the tags."
      saving={useIsWritingTransaction('tags', transaction.id)}
      disabled={draft.tags === null}
      onSave={async () => {
        await updateTransactionTags({id: transaction.id, tagIds: draft.tags ?? []});
        onSaved(draft);
      }}
    />
  );
}

type SettingProps = {transaction: BankTransaction; isShown: IsShown; onDone: () => void};

export function TotalsStep({transaction, isShown, onDone}: SettingProps) {
  const {updateLeftOutOfTotals} = useUpdateLeftOutOfTotals();
  const leaveOut = !transaction.leftOutOfTotals;
  return (
    <div className='flex flex-col gap-3'>
      <h3 className={QUESTION}>
        {leaveOut ? 'Leave out of income and spending?' : 'Count in totals again?'}
      </h3>
      <p className={HINT}>
        {leaveOut
          ? "It stays in your transactions, but income and spending don't count it."
          : 'It counts toward income or spending again.'}
      </p>
      <SaveButton
        className='mt-2'
        transaction={transaction}
        isShown={isShown}
        label={leaveOut ? 'Leave out of totals' : 'Count in totals'}
        failure="Couldn't save whether it counts in totals."
        saving={useIsWritingTransaction('totals', transaction.id)}
        onSave={async () => {
          await updateLeftOutOfTotals({id: transaction.id, leftOutOfTotals: leaveOut});
          onDone();
        }}
      />
    </div>
  );
}

export function TransferStep({transaction, isShown, onDone}: SettingProps) {
  const {updateBankTransactionOwnTransfer} = useUpdateBankTransactionOwnTransfer();
  const marked = Boolean(transaction.ownTransfer);
  return (
    <div className='flex flex-col gap-3'>
      <h3 className={QUESTION}>
        {marked ? 'Treat as a regular transaction?' : 'Between your own accounts?'}
      </h3>
      <p className={HINT}>
        {marked
          ? 'It counts toward income or spending again.'
          : 'Own transfers are left out of income and spending.'}
      </p>
      <SaveButton
        className='mt-2'
        transaction={transaction}
        isShown={isShown}
        label={marked ? 'Unmark own transfer' : 'Mark as own transfer'}
        failure="Couldn't save the own-transfer setting."
        saving={useIsWritingTransaction('transfer', transaction.id)}
        onSave={async () => {
          await updateBankTransactionOwnTransfer({
            id: transaction.id,
            override: marked ? 'UNMARKED' : 'MARKED',
            counterpartId: transaction.ownTransfer?.counterpart?.id,
          });
          onDone();
        }}
      />
    </div>
  );
}
