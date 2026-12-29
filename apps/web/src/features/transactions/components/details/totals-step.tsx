import {useMutation} from '@tanstack/react-query';
import type {BankTransaction} from '@wisp/contracts';
import {useState} from 'react';

import {Choice} from '@/components/core/choice';
import {notice} from '@/components/core/notice';
import {mayHaveArrived, useIsWritingTransaction} from '@/features/banking/api/transaction-writes';
import {useReadStoredTransaction} from '@/features/banking/api/use-get-bank-transaction';
import {useUpdateLeftOutOfTotals} from '@/features/banking/api/use-left-out-of-totals';
import {
  OTHER_SIDE_MARKED,
  useUpdateBankTransactionOwnTransfer,
} from '@/features/banking/api/use-update-bank-transaction-own-transfer';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {useIsOnline} from '@/hooks/use-connection';
import {isReportedElsewhere} from '@/utils/api';
import {offlineReason} from '@/utils/offline-reason';
import {afterLanding} from '@/utils/page-changes';

import {
  type TotalsChoice,
  isStoredAs,
  storedTotalsChoice,
  totalsChange,
  totalsChoices,
} from '../../utils/details';
import type {IsShown} from './edit-steps';

const FAILURE = "Couldn't save how this transaction counts.";

type Attempt = {choice: TotalsChoice; from: TotalsChoice; outcome: 'saving' | 'failed'};

export function TotalsStep({
  transaction,
  isShown,
  onDone,
  onHint,
}: {
  transaction: BankTransaction;
  isShown: IsShown;
  onDone: () => void;
  onHint: (hint: string | null) => void;
}) {
  const [choices] = useState(() => totalsChoices(transaction));
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const {updateLeftOutOfTotals} = useUpdateLeftOutOfTotals({savesChange: false});
  const {updateBankTransactionOwnTransfer, otherSideIsMarked} = useUpdateBankTransactionOwnTransfer(
    {savesChange: false},
  );
  const readStored = useReadStoredTransaction();
  const {id} = transaction;
  const isWritingTransfer = useIsWritingTransaction('transfer', id);
  const isWritingTotals = useIsWritingTransaction('totals', id);
  const saving = attempt?.outcome === 'saving' || isWritingTransfer || isWritingTotals;
  const online = useIsOnline();
  const stored = storedTotalsChoice(transaction);
  const ticked = attempt?.outcome === 'saving' ? attempt.from : stored;

  const sayOtherSide = async (isOwnTransfer: boolean) => {
    onHint(null);
    const counterpartId = transaction.ownTransfer?.counterpart?.id;
    if (
      !isOwnTransfer &&
      counterpartId &&
      (await otherSideIsMarked(counterpartId).catch(() => false))
    )
      onHint(OTHER_SIDE_MARKED);
  };

  const send = async (choice: TotalsChoice) => {
    const {ownTransfer, leftOut} = totalsChange(transaction, choice);
    if (ownTransfer !== undefined) {
      await updateBankTransactionOwnTransfer({
        id,
        override: ownTransfer ? 'MARKED' : 'UNMARKED',
        counterpartId: transaction.ownTransfer?.counterpart?.id,
        quietIfUnanswered: true,
      });
      void sayOtherSide(ownTransfer);
    }
    if (leftOut !== undefined)
      await updateLeftOutOfTotals({id, leftOutOfTotals: leftOut, quietIfUnanswered: true});
  };

  const {mutateAsync: sendOrFindStored} = useMutation({
    meta: {savesChange: true},
    mutationFn: async (choice: TotalsChoice) => {
      try {
        await send(choice);
      } catch (error) {
        const now = mayHaveArrived(error) ? await readStored(id) : null;
        if (now && Boolean(now.ownTransfer) !== Boolean(transaction.ownTransfer))
          void sayOtherSide(Boolean(now.ownTransfer));
        if (!now || !isStoredAs(now, choice)) throw error;
      }
    },
  });

  const save = async (choice: TotalsChoice) => {
    setAttempt({choice, from: stored, outcome: 'saving'});
    try {
      await afterLanding(sendOrFindStored(choice));
    } catch (error) {
      const reported = isReportedElsewhere(error);
      setAttempt(reported ? null : {choice, from: stored, outcome: 'failed'});
      if (!reported && !isShown())
        notice.failure(`${FAILURE} Try again.`, {
          description: resolveBankTransactionDisplayTitle(transaction),
        });
      return;
    }
    onDone();
  };

  const locked = () => {
    if (saving) return 'saving';
    return online ? undefined : 'off';
  };
  return (
    <div className='flex flex-col font-text'>
      <h3 id='how-it-counts' className='pb-1.5 font-display text-target text-ink'>
        How should this count?
      </h3>
      <div role='group' aria-labelledby='how-it-counts' className='flex flex-col pb-1'>
        {choices.map(({choice, label, detail}) => (
          <Choice
            key={choice}
            checked={choice === ticked}
            detail={detail}
            outcome={attempt?.choice === choice ? attempt.outcome : undefined}
            locked={locked()}
            onClick={() => (choice === stored ? onDone() : void save(choice))}
          >
            {label}
          </Choice>
        ))}
      </div>
      <p role='status' className='text-detail text-ink-quiet'>
        {saving ? <span className='sr-only'>Saving…</span> : !online && offlineReason('save')}
      </p>
      {attempt?.outcome === 'failed' && (
        <p role='alert' className='sr-only'>
          {FAILURE}
        </p>
      )}
    </div>
  );
}
