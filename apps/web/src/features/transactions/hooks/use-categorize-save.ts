import {useMutation, useQueryClient} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_BULK_MAX_IDS,
  type BankTransactionBulkCategoryUpdate,
  type BankTransactionCategory,
  type BankTransactionUndoReference,
  formatRetryAfter,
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
import {formatCount} from '@/utils/count';
import {saveFailureText, saveFailureTexts, whenToTryAgain} from '@/utils/save-failure';

export type Filing = {category: BankTransactionCategory; transactionIds: string[]};

type Answer = {updated: number} & BankTransactionUndoReference;

const NOT_SAVED = "Couldn't save the transaction category. Try again.";
const partNotSaved = (left: number, all: number, again: string) =>
  `Couldn't categorize ${formatCount(left)} of ${formatCount(all)} payments. ${again}`;
const NOT_CONFIRMED = `${UNCONFIRMED_SAVE}. Try again.`;
const SAVE_FAILURES: [string, ...string[]] = [NOT_CONFIRMED, ...saveFailureTexts(NOT_SAVED)];
export const saveFailureRoom = (payments: number): [string, ...string[]] =>
  payments > BANK_TRANSACTION_BULK_MAX_IDS
    ? [...SAVE_FAILURES, partNotSaved(payments, payments, formatRetryAfter(59 * 60))]
    : SAVE_FAILURES;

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
  onUnconfirmed,
  onRepeatRefused,
}: {
  open: boolean;
  onSaved: (filing: Filing) => void;
  onPartSaved: (filing: Filing) => void;
  onUnconfirmed: (transactionIds: string[]) => void;
  onRepeatRefused: (transactionIds: string[]) => void;
}) {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    meta: {savesChange: true},
    mutationFn: async ({
      attempt,
      arrived,
    }: {
      attempt: CorrectionAttempt<Filing>;
      arrived: string[];
    }) => {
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
        arrived.push(...part.transactionIds);
      }
    },
  });
  const {unconfirmed, save, repeat, end} = useCorrectionAttempt<Filing, void>((attempt) =>
    mutateAsync({attempt, arrived: []}),
  );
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

  const settle = async (
    filing: Filing,
    start: (send: (attempt: CorrectionAttempt<Filing>) => Promise<void>) => Promise<void>,
    isRepeat = false,
  ) => {
    const saved: string[] = [];
    setFailure(undefined);
    setSent(filing);
    const report = (text: string) =>
      isOpen.current ? setFailure(text) : void notice.failure(text);
    try {
      await start((attempt) => mutateAsync({attempt, arrived: saved}));
      if (isOpen.current) onSaved(filing);
    } catch (error) {
      if (isReportedElsewhere(error)) return setSent(null);
      if (isOpen.current && saved.length > 0) onPartSaved({...filing, transactionIds: saved});
      const left = filing.transactionIds.filter((id) => !saved.includes(id));
      if (error instanceof UnconfirmedSaveError) {
        if (isOpen.current) onUnconfirmed(left);
        report(isOpen.current ? NOT_CONFIRMED : error.message);
        return;
      }
      if (isRepeat && isOpen.current) onRepeatRefused(left);
      report(
        saved.length > 0
          ? partNotSaved(left.length, filing.transactionIds.length, whenToTryAgain(error))
          : saveFailureText(error, NOT_SAVED),
      );
    }
  };

  return {
    category: sent?.category ?? null,
    isSaving: isPending,
    isUnconfirmed: unconfirmed !== null,
    failure,
    save: (filing: Filing) => void settle(filing, (send) => save(filing, send)),
    sendAgain: () => {
      if (unconfirmed) void settle(unconfirmed, (send) => repeat(unconfirmed, send), true);
    },
    forgetFailure: () => setFailure(undefined),
    leave,
  };
}
