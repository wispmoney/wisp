import type {BankTransaction} from '@wisp/contracts';
import {useRef, useState} from 'react';

import {Choice} from '@/components/core/choice';
import {useIsWritingTransaction} from '@/features/banking/api/transaction-writes';
import {useUpdateLeftOutOfTotals} from '@/features/banking/api/use-left-out-of-totals';
import {
  OTHER_SIDE_MARKED,
  useUpdateBankTransactionOwnTransfer,
} from '@/features/banking/api/use-update-bank-transaction-own-transfer';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {useIsOnline} from '@/hooks/use-connection';
import {isReportedElsewhere} from '@/utils/api';
import {cn} from '@/utils/cn';

import {
  type TotalsChoice,
  offlineReason,
  storedTotalsChoice,
  totalsChange,
  totalsChoices,
} from '../../utils/details';
import {toastFailure} from '../../utils/toast-outcome';
import type {IsShown} from './edit-steps';

const FAILURE = "Couldn't save how this transaction counts.";

const OUTCOME = {
  saving: <span>Saving…</span>,
  failed: <span className='text-negative'>Couldn&apos;t save · Try again</span>,
};

type Attempt = {choice: TotalsChoice; state: 'saving' | 'failed'};

export function TotalsStep({
  transaction,
  isShown,
  onDone,
  onHint,
}: {
  transaction: BankTransaction;
  isShown: IsShown;
  onDone: () => void;
  onHint: (hint: string) => void;
}) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const unmarkedOtherSide = useRef<BankTransaction['id'] | null>(null);
  const {updateLeftOutOfTotals} = useUpdateLeftOutOfTotals();
  const {updateBankTransactionOwnTransfer, otherSideIsMarked} =
    useUpdateBankTransactionOwnTransfer();
  const {id} = transaction;
  const isWritingTransfer = useIsWritingTransaction('transfer', id);
  const isWritingTotals = useIsWritingTransaction('totals', id);
  const saving = attempt?.state === 'saving' || isWritingTransfer || isWritingTotals;
  const online = useIsOnline();
  const stored = storedTotalsChoice(transaction);

  const save = async (choice: TotalsChoice) => {
    const {ownTransfer, leftOut} = totalsChange(transaction, choice);
    const counterpartId = transaction.ownTransfer?.counterpart?.id;
    setAttempt({choice, state: 'saving'});
    try {
      if (ownTransfer !== undefined) {
        await updateBankTransactionOwnTransfer({
          id,
          override: ownTransfer ? 'MARKED' : 'UNMARKED',
          counterpartId,
        });
        unmarkedOtherSide.current = ownTransfer ? null : (counterpartId ?? null);
      }
      if (leftOut !== undefined) await updateLeftOutOfTotals({id, leftOutOfTotals: leftOut});
    } catch (error) {
      const reported = isReportedElsewhere(error);
      setAttempt(reported ? null : {choice, state: 'failed'});
      if (!reported && !isShown())
        toastFailure(resolveBankTransactionDisplayTitle(transaction), `${FAILURE} Try again.`);
      return;
    }
    onDone();
    const otherSide = unmarkedOtherSide.current;
    if (otherSide && (await otherSideIsMarked(otherSide).catch(() => false)))
      onHint(OTHER_SIDE_MARKED);
  };

  return (
    <div className='flex flex-col font-text'>
      <h3 id='how-it-counts' className='pb-1.5 font-display text-target text-ink'>
        How should this count?
      </h3>
      <div role='group' aria-labelledby='how-it-counts' className='flex flex-col'>
        {totalsChoices(transaction).map(({choice, label, meaning, reason}) => {
          const outcome = attempt?.choice === choice ? OUTCOME[attempt.state] : null;
          return (
            <Choice
              key={choice}
              checked={choice === stored}
              aria-disabled={saving || !online || undefined}
              className={cn(
                'min-h-choice-lines',
                saving && 'cursor-default',
                !online && 'cursor-default opacity-50',
              )}
              onClick={() => {
                if (saving || !online) return;
                if (choice === stored) onDone();
                else void save(choice);
              }}
            >
              <span className='block'>{label}</span>
              <span className='grid text-detail text-ink-quiet *:col-start-1 *:row-start-1'>
                <span className={cn(outcome && 'invisible')}>
                  {meaning}
                  {reason && <span className='block'>{reason}</span>}
                </span>
                {outcome}
              </span>
            </Choice>
          );
        })}
      </div>
      <p role='status' className={cn('pt-1 text-detail text-ink-quiet', saving && 'sr-only')}>
        {saving ? 'Saving…' : !online && offlineReason('save')}
      </p>
      {attempt?.state === 'failed' && (
        <p role='alert' className='sr-only'>
          {FAILURE}
        </p>
      )}
    </div>
  );
}
