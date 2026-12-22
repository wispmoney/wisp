import {type QueryClient, useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankTransactionBulkSelection, BankTransactionSaveReference} from '@wisp/contracts';
import {useCallback, useEffect, useRef, useState} from 'react';

import {HttpError, api, isReportedElsewhere} from '@/utils/api';

import {type TransactionWrite, mayHaveArrived, writeTransactions} from './transaction-writes';

export type CorrectionAttempt<Change> = Change & Required<BankTransactionSaveReference>;

const NOTHING_SAVED_STATUSES = [400, 404, 422];

const saysNothingWasSaved = (error: unknown) =>
  error instanceof HttpError && NOTHING_SAVED_STATUSES.includes(error.status);

export class UnconfirmedSaveError extends Error {}

export const UNCONFIRMED_SAVE = "Couldn't confirm whether the change was saved";

export const saveFailure = (error: unknown, nothingSaved: string) =>
  error instanceof UnconfirmedSaveError ? error.message : nothingSaved;

export const NO_CHANGES = 'No transactions changed';

export type SendOptions = {quiet?: boolean; onLost?: () => void};

export async function sendCorrection<Answer, Change = object>(
  path: string,
  attempt: CorrectionAttempt<Change>,
  {quiet = false, onLost}: SendOptions = {},
): Promise<Answer> {
  try {
    return await api.patch<Answer>(path, attempt, {quiet, quietIfUnanswered: true});
  } catch (error) {
    if (!mayHaveArrived(error)) throw error;
  }
  onLost?.();
  try {
    return await api.patch<Answer>(path, attempt, {quiet: true});
  } catch (error) {
    if (isReportedElsewhere(error) || saysNothingWasSaved(error)) throw error;
    throw new UnconfirmedSaveError();
  }
}

export function useCorrectionAttempt<Change extends object, Answer>(
  send: (attempt: CorrectionAttempt<Change>) => Promise<Answer>,
  shownFor: string | null = '',
) {
  const [unconfirmed, setUnconfirmed] = useState<CorrectionAttempt<Change> | null>(null);
  const onScreen = useRef<CorrectionAttempt<Change> | null>(null);
  const end = useCallback(() => {
    onScreen.current = null;
    setUnconfirmed(null);
  }, []);
  useEffect(() => end, [end, shownFor]);

  const run = async (attempt: CorrectionAttempt<Change>, isRepeat: boolean) => {
    onScreen.current = shownFor === null ? null : attempt;
    const isShown = () => onScreen.current === attempt;
    try {
      const answer = await send(attempt);
      if (isShown()) end();
      return answer;
    } catch (error) {
      if (isReportedElsewhere(error)) throw error;
      const isUnconfirmed =
        error instanceof UnconfirmedSaveError || (isRepeat && !saysNothingWasSaved(error));
      if (!isUnconfirmed) {
        if (isShown()) end();
        throw error;
      }
      if (!isShown())
        throw new UnconfirmedSaveError(`${UNCONFIRMED_SAVE}. Check it before you try again.`);
      setUnconfirmed(attempt);
      throw new UnconfirmedSaveError(`${UNCONFIRMED_SAVE}. Try again.`);
    }
  };

  return {
    unconfirmed,
    start: (change: Change) => {
      setUnconfirmed(null);
      return run({...change, saveId: crypto.randomUUID()}, false);
    },
    repeat: (attempt: CorrectionAttempt<Change>) => run(attempt, true),
    end,
  };
}

type BulkCorrection<Change> = {
  path: string;
  kind: TransactionWrite<unknown>['kind'];
  ids?: (change: Change) => TransactionWrite<unknown>['ids'];
  refresh: (queryClient: QueryClient) => Promise<unknown>;
};

export function useBulkCorrection<
  Change extends BankTransactionBulkSelection & BankTransactionSaveReference,
  Answer,
>(
  {
    path,
    kind,
    ids = ({transactionIds}) => transactionIds ?? 'any',
    refresh,
  }: BulkCorrection<Change>,
  shownFor?: string | null,
) {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<Answer, Error, CorrectionAttempt<Change>>({
    mutationFn: (attempt) =>
      writeTransactions(queryClient, {
        kind,
        ids: ids(attempt),
        send: () => sendCorrection<Answer, Change>(path, attempt),
      }),
    onSuccess: () => refresh(queryClient),
  });
  return {...useCorrectionAttempt<Change, Answer>(mutateAsync, shownFor), isPending};
}
