import {useMutation, useQueryClient} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_BULK_MAX_IDS,
  type BankTransactionBulkCategoryUpdate,
  type BankTransactionCategory,
  type BankTransactionUndoReference,
} from '@wisp/contracts';
import {useEffect, useEffectEvent, useRef, useState} from 'react';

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
const partlySaved = (saved: number, all: number) =>
  `Saved ${saved.toLocaleString()} of ${all.toLocaleString()} payments. Try again for the rest.`;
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

const partsOf = ({transactionIds, saveId, category}: CorrectionAttempt<Filing>) =>
  Array.from(
    {length: Math.ceil(transactionIds.length / BANK_TRANSACTION_BULK_MAX_IDS)},
    (_, part) => {
      const from = part * BANK_TRANSACTION_BULK_MAX_IDS;
      return {
        transactionIds: transactionIds.slice(from, from + BANK_TRANSACTION_BULK_MAX_IDS),
        category,
        scope: 'SELECTED' as const,
        saveId: saveIdOf(saveId, part),
      };
    },
  );

export function useCategorizeSave({
  open,
  onSaved,
  onPartSaved,
}: {
  open: boolean;
  onSaved: (filing: Filing) => void;
  onPartSaved: (filing: Filing) => void;
}) {
  const queryClient = useQueryClient();
  const arrived = useRef<string[]>([]);
  const {mutateAsync, isPending} = useMutation({
    mutationFn: async (attempt: CorrectionAttempt<Filing>) => {
      arrived.current = [];
      for (const part of partsOf(attempt)) {
        await writeTransactions<Answer>(queryClient, {
          kind: 'category',
          ids: part.transactionIds,
          send: () =>
            sendCorrection<Answer, Omit<BankTransactionBulkCategoryUpdate, 'saveId'>>(
              '/bank-transactions/bulk-category',
              part,
              {quiet: true},
            ),
          changedSomething: replacesUndo,
          refresh: () => invalidateBankDerivedData(queryClient),
        });
        arrived.current.push(...part.transactionIds);
      }
    },
  });
  const {unconfirmed, save, repeat, end} = useCorrectionAttempt<Filing, void>(mutateAsync);
  const [sent, setSent] = useState<Filing | null>(null);
  const [failure, setFailure] = useState<string>();

  const leave = () => {
    if (unconfirmed && !isPending) {
      notice.failure(LEFT_UNCONFIRMED);
      void invalidateBankDerivedData(queryClient);
    }
    end();
    setSent(null);
    setFailure(undefined);
  };
  const isOpen = useRef(false);
  const onClosed = useEffectEvent(leave);
  useEffect(() => {
    if (!open) return;
    const session = getSessionSignal();
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      if (!session.aborted) onClosed();
    };
  }, [open]);

  const settle = async (filing: Filing, answer: Promise<void>) => {
    setFailure(undefined);
    setSent(filing);
    const report = (text: string) =>
      isOpen.current ? setFailure(text) : void notice.failure(text);
    try {
      await answer;
      if (isOpen.current) onSaved(filing);
    } catch (error) {
      if (isReportedElsewhere(error)) return setSent(null);
      const saved = arrived.current;
      if (isOpen.current && saved.length > 0) onPartSaved({...filing, transactionIds: saved});
      if (error instanceof UnconfirmedSaveError)
        report(isOpen.current ? NOT_CONFIRMED : error.message);
      else
        report(
          saveFailureText(
            error,
            saved.length > 0 ? partlySaved(saved.length, filing.transactionIds.length) : NOT_SAVED,
          ),
        );
    }
  };

  return {
    category: sent?.category ?? null,
    isSaving: isPending,
    isUnconfirmed: unconfirmed !== null,
    failure,
    save: (filing: Filing) => void settle(filing, save(filing)),
    sendAgain: () => {
      if (unconfirmed) void settle(unconfirmed, repeat(unconfirmed));
    },
    forgetFailure: () => setFailure(undefined),
    leave,
  };
}
