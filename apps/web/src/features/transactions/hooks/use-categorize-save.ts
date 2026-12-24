import {useMutation, useQueryClient} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_BULK_MAX_IDS,
  type BankTransactionBulkCategoryUpdate,
  type BankTransactionCategory,
  type BankTransactionUndoReference,
} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {invalidateBankDerivedData} from '@/features/banking/api/invalidate-bank-derived-data';
import {writeTransactions} from '@/features/banking/api/transaction-writes';
import {replacesUndo} from '@/features/banking/api/undo-reference';
import {
  type CorrectionAttempt,
  LEFT_UNCONFIRMED,
  UNCONFIRMED_SAVE,
  UnconfirmedSaveError,
  sendCorrection,
  useCorrectionAttempt,
} from '@/features/banking/api/use-correction-attempt';
import {getSessionSignal, isReportedElsewhere} from '@/utils/api';
import {saveFailureText, saveFailureTexts} from '@/utils/save-failure';

export type Filing = {category: BankTransactionCategory; transactionIds: string[]};

type Answer = {updated: number} & BankTransactionUndoReference;

const NOT_SAVED = "Couldn't save the transaction category. Try again.";
const NOT_CONFIRMED = `${UNCONFIRMED_SAVE}. Try again.`;
export const SAVE_FAILURES: [string, ...string[]] = [NOT_CONFIRMED, ...saveFailureTexts(NOT_SAVED)];

const PART_DIGITS = 4;
const saveIdOf = (saveId: string, part: number) =>
  part === 0
    ? saveId
    : saveId.slice(0, -PART_DIGITS) +
      ((parseInt(saveId.slice(-PART_DIGITS), 16) + part) % 16 ** PART_DIGITS)
        .toString(16)
        .padStart(PART_DIGITS, '0');

async function send({category, transactionIds, saveId}: CorrectionAttempt<Filing>) {
  let changed: Answer = {updated: 0};
  for (let part = 0; part * BANK_TRANSACTION_BULK_MAX_IDS < transactionIds.length; part++) {
    const from = part * BANK_TRANSACTION_BULK_MAX_IDS;
    const answer = await sendCorrection<Answer, Omit<BankTransactionBulkCategoryUpdate, 'saveId'>>(
      '/bank-transactions/bulk-category',
      {
        transactionIds: transactionIds.slice(from, from + BANK_TRANSACTION_BULK_MAX_IDS),
        category,
        scope: 'SELECTED',
        saveId: saveIdOf(saveId, part),
      },
      {quiet: true},
    );
    changed = {...answer, updated: changed.updated + answer.updated};
  }
  return changed;
}

export function useCategorizeSave(onSaved: (filing: Filing) => void) {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    mutationFn: (attempt: CorrectionAttempt<Filing>) =>
      writeTransactions<Answer>(queryClient, {
        kind: 'category',
        ids: attempt.transactionIds,
        send: () => send(attempt),
        changedSomething: replacesUndo,
        refresh: () => invalidateBankDerivedData(queryClient),
      }),
  });
  const {unconfirmed, save, repeat, end} = useCorrectionAttempt<Filing, Answer>(mutateAsync);
  const [sent, setSent] = useState<Filing | null>(null);
  const [failure, setFailure] = useState<string>();

  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  const leaveUnconfirmed = () => {
    if (!unconfirmed || isPending) return;
    notice.failure(LEFT_UNCONFIRMED);
    void invalidateBankDerivedData(queryClient);
  };
  const latestLeave = useRef(leaveUnconfirmed);
  useEffect(() => {
    latestLeave.current = leaveUnconfirmed;
  });
  useEffect(() => {
    const session = getSessionSignal();
    return () => {
      if (!session.aborted) latestLeave.current();
    };
  }, []);

  const settle = async (filing: Filing, answer: Promise<Answer>) => {
    setFailure(undefined);
    setSent(filing);
    try {
      await answer;
      if (isShown.current) onSaved(filing);
    } catch (error) {
      if (isReportedElsewhere(error)) setSent(null);
      else if (error instanceof UnconfirmedSaveError)
        if (isShown.current) setFailure(NOT_CONFIRMED);
        else notice.failure(error.message);
      else if (isShown.current) setFailure(saveFailureText(error, NOT_SAVED));
      else notice.failure(NOT_SAVED);
    }
  };
  const sendAgain = () => {
    if (unconfirmed && !isPending) void settle(unconfirmed, repeat(unconfirmed));
  };

  return {
    category: sent?.category ?? null,
    isSaving: isPending,
    isUnconfirmed: unconfirmed !== null,
    failure,
    save: (filing: Filing) => void settle(filing, save(filing)),
    sendAgain,
    forgetFailure: () => setFailure(undefined),
    leave: () => {
      leaveUnconfirmed();
      end();
      setSent(null);
      setFailure(undefined);
    },
  };
}
