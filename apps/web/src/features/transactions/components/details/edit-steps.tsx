import {useIsMutating} from '@tanstack/react-query';
import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {SearchList} from '@/components/core/search-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {useUpdateLeftOutOfTotals} from '@/features/banking/api/use-left-out-of-totals';
import {
  NOTE_UPDATE_KEY,
  TAGS_UPDATE_KEY,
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
import {wasToasted} from '@/utils/api';

import {OfflineNote} from './offline-note';
import type {Draft, DraftChange} from './transaction-details';

type StepProps = {
  transaction: BankTransaction;
  draft: Draft;
  onChange: (draft: DraftChange) => void;
};

const QUESTION = 'font-display text-target text-ink';
const HINT = 'text-detail text-ink-quiet';
const FAILURE = 'text-detail text-negative';
const OFFLINE = "You're offline. Connect to the internet to save this change.";

function useSavingElsewhere(mutationKey: readonly string[], id: BankTransaction['id']) {
  return (
    useIsMutating({
      mutationKey: [...mutationKey],
      predicate: (mutation) => (mutation.state.variables as {id?: string} | undefined)?.id === id,
    }) > 0
  );
}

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

export function SaveNote({
  transaction,
  draft,
  onSaved,
}: {
  transaction: BankTransaction;
  draft: Draft;
  onSaved: (saved: Draft) => void;
}) {
  const {updateNote, isPending} = useUpdateNote();
  const saving = useSavingElsewhere(NOTE_UPDATE_KEY, transaction.id) || isPending;
  const online = useIsOnline();
  const [failures, setFailures] = useState(0);
  const save = async () => {
    try {
      await updateNote({id: transaction.id, note: (draft.note ?? '').trim() || null});
      setFailures(0);
      onSaved(draft);
    } catch (error) {
      if (!wasToasted(error)) setFailures((count) => count + 1);
    }
  };
  return (
    <div className='flex w-full flex-col gap-2'>
      <Button
        className='w-full'
        busy={saving}
        busyLabel='Saving…'
        disabled={draft.note === null || !online}
        onClick={() => void save()}
      >
        {failures > 0 ? 'Try again' : 'Save note'}
      </Button>
      {!online && !saving ? (
        <OfflineNote>{OFFLINE}</OfflineNote>
      ) : (
        failures > 0 && (
          <p key={failures} role='alert' className={FAILURE}>
            {"Couldn't save the note."}
          </p>
        )
      )}
    </div>
  );
}

export function TagsStep({transaction, draft, onChange}: StepProps) {
  const {tags, isError, error, refetch} = useGetTags();
  const {createTag, isPending} = useCreateTag();
  const online = useIsOnline();
  const [query, setQuery] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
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
      setFailure(tagSaveFailure(caught, "Couldn't create the tag. Try again."));
    }
  };
  return (
    <div className='flex flex-col gap-2'>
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
          {`Add "${name}"`}
        </Button>
      )}
      {failure && (
        <p role='alert' className={FAILURE}>
          {failure}
        </p>
      )}
    </div>
  );
}

export function SaveTags({
  transaction,
  draft,
  onSaved,
}: {
  transaction: BankTransaction;
  draft: Draft;
  onSaved: (saved: Draft) => void;
}) {
  const {updateTransactionTags, isPending} = useUpdateTransactionTags();
  const saving = useSavingElsewhere(TAGS_UPDATE_KEY, transaction.id) || isPending;
  const online = useIsOnline();
  const [failures, setFailures] = useState(0);
  const save = async () => {
    try {
      await updateTransactionTags({id: transaction.id, tagIds: draft.tags ?? []});
      setFailures(0);
      onSaved(draft);
    } catch (error) {
      if (!wasToasted(error)) setFailures((count) => count + 1);
    }
  };
  return (
    <div className='flex w-full flex-col gap-2'>
      <Button
        className='w-full'
        busy={saving}
        busyLabel='Saving…'
        disabled={draft.tags === null || !online}
        onClick={() => void save()}
      >
        {failures > 0 ? 'Try again' : 'Save tags'}
      </Button>
      {!online && !saving ? (
        <OfflineNote>{OFFLINE}</OfflineNote>
      ) : (
        failures > 0 && (
          <p key={failures} role='alert' className={FAILURE}>
            {"Couldn't save the tags."}
          </p>
        )
      )}
    </div>
  );
}

export function TotalsStep({
  transaction,
  onDone,
}: {
  transaction: BankTransaction;
  onDone: () => void;
}) {
  const {updateLeftOutOfTotals, isPending} = useUpdateLeftOutOfTotals();
  const online = useIsOnline();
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
      <Button
        className='mt-2 w-full'
        busy={isPending}
        busyLabel='Saving…'
        disabled={!online}
        onClick={() =>
          updateLeftOutOfTotals(
            {id: transaction.id, leftOutOfTotals: leaveOut},
            {onSuccess: onDone},
          )
        }
      >
        {leaveOut ? 'Leave out of totals' : 'Count in totals'}
      </Button>
      {!online && <OfflineNote>{OFFLINE}</OfflineNote>}
    </div>
  );
}

export function TransferStep({
  transaction,
  onDone,
}: {
  transaction: BankTransaction;
  onDone: () => void;
}) {
  const {updateBankTransactionOwnTransfer, isPending} = useUpdateBankTransactionOwnTransfer();
  const online = useIsOnline();
  const marked = Boolean(transaction.ownTransfer);
  const save = async () => {
    try {
      await updateBankTransactionOwnTransfer({
        id: transaction.id,
        override: marked ? 'UNMARKED' : 'MARKED',
        counterpartId: transaction.ownTransfer?.counterpart?.id,
      });
      onDone();
    } catch {
      return;
    }
  };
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
      <Button
        className='mt-2 w-full'
        busy={isPending}
        busyLabel='Saving…'
        disabled={!online}
        onClick={() => void save()}
      >
        {marked ? 'Unmark own transfer' : 'Mark as own transfer'}
      </Button>
      {!online && <OfflineNote>{OFFLINE}</OfflineNote>}
    </div>
  );
}
