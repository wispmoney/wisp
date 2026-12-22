import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {SearchList} from '@/components/core/search-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {useIsWritingTransaction} from '@/features/banking/api/transaction-writes';
import {useUpdateLeftOutOfTotals} from '@/features/banking/api/use-left-out-of-totals';
import {tagSaveFailure, useCreateTag, useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {
  OTHER_SIDE_MARKED,
  useUpdateBankTransactionOwnTransfer,
} from '@/features/banking/api/use-update-bank-transaction-own-transfer';
import {TagDot} from '@/features/banking/components/tag-pill';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {useIsOnline} from '@/hooks/use-connection';
import {isReportedElsewhere} from '@/utils/api';

import {DRAFT_FAILURE} from '../../utils/details';
import {toastFailure} from '../../utils/toast-outcome';
import {CommitButton} from './commit-button';
import type {Draft, DraftChange, DraftKind} from './transaction-details';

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
        className='min-h-28 w-full resize-none rounded-field bg-surface px-3 py-2.5 text-field text-ink field-ring outline-none placeholder:text-ink-quiet'
      />
    </label>
  );
}

type IsShown = () => boolean;

const COULD_NOT_SAVE = "Couldn't save · Try again";

function SaveSetting({
  transaction,
  label,
  failure,
  saving,
  isShown,
  onSave,
}: {
  transaction: BankTransaction;
  label: string;
  failure: string;
  saving: boolean;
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
      else toastFailure(resolveBankTransactionDisplayTitle(transaction), `${failure} Try again.`);
    }
  };
  return (
    <CommitButton
      className='mt-2'
      busy={saving}
      isRetry={failed}
      failure={failed ? failure : null}
      onClick={() => void save()}
    >
      {failed ? COULD_NOT_SAVE : label}
    </CommitButton>
  );
}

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
      isRetry={failed}
      disabled={draft[kind] === null}
      failure={failed ? DRAFT_FAILURE[kind] : null}
      onClick={onSave}
    >
      {failed ? COULD_NOT_SAVE : `Save ${kind}`}
    </CommitButton>
  );
}

export function TagsStep({transaction, draft, isShown, onChange}: StepProps & {isShown: IsShown}) {
  const {tags, isError, error, refetch} = useGetTags();
  const {createTag, isPending} = useCreateTag();
  const online = useIsOnline();
  const [query, setQuery] = useState('');
  const typed = useRef('');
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
      if (isShown() && typed.current === name) setFailure({name, text});
      else toastFailure(name, text);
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
        onQueryChange={(next) => {
          typed.current = next.trim();
          setQuery(next);
        }}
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

type SettingProps = {transaction: BankTransaction; isShown: IsShown; onDone: () => void};
type TransferProps = SettingProps & {onHint: (hint: string) => void};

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
      <SaveSetting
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

export function TransferStep({transaction, isShown, onDone, onHint}: TransferProps) {
  const {updateBankTransactionOwnTransfer, otherSideIsMarked} =
    useUpdateBankTransactionOwnTransfer();
  const marked = Boolean(transaction.ownTransfer);
  const counterpartId = transaction.ownTransfer?.counterpart?.id;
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
      <SaveSetting
        transaction={transaction}
        isShown={isShown}
        label={marked ? 'Unmark own transfer' : 'Mark as own transfer'}
        failure="Couldn't save the own-transfer setting."
        saving={useIsWritingTransaction('transfer', transaction.id)}
        onSave={async () => {
          await updateBankTransactionOwnTransfer({
            id: transaction.id,
            override: marked ? 'UNMARKED' : 'MARKED',
            counterpartId,
          });
          onDone();
          if (
            marked &&
            counterpartId &&
            (await otherSideIsMarked(counterpartId).catch(() => false))
          )
            onHint(OTHER_SIDE_MARKED);
        }}
      />
    </div>
  );
}
