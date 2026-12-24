import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction} from '@wisp/contracts';
import {useState} from 'react';

import {FIELD_LOOK} from '@/components/core/field';
import {useIsWritingTransaction} from '@/features/banking/api/transaction-writes';
import {useUpdateLeftOutOfTotals} from '@/features/banking/api/use-left-out-of-totals';
import {
  OTHER_SIDE_MARKED,
  useUpdateBankTransactionOwnTransfer,
} from '@/features/banking/api/use-update-bank-transaction-own-transfer';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {isReportedElsewhere} from '@/utils/api';
import {cn} from '@/utils/cn';

import {DRAFT_FAILURE} from '../../utils/details';
import {toastFailure} from '../../utils/toast-outcome';
import {FindOrAddTag} from '../find-or-add-tag';
import {CommitButton} from './commit-button';
import type {Draft, DraftChange, DraftKind} from './transaction-details';

type StepProps = {
  transaction: BankTransaction;
  draft: Draft;
  onChange: (draft: DraftChange) => void;
};

const QUESTION = 'font-display text-target text-ink';
const HINT = 'text-detail text-ink-quiet';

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
  const saved = transaction.tags.map(({id}) => id);
  return (
    <FindOrAddTag
      multiple
      value={draft.tags ?? saved}
      onValueChange={(tags) => onChange({tags})}
      onCreated={({id}) => onChange((current) => ({tags: [...(current.tags ?? saved), id]}))}
      isShown={isShown}
      onUnseenFailure={toastFailure}
    />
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
