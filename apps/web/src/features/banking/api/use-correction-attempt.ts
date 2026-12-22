import {type QueryClient, useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankTransactionBulkSelection, BankTransactionSaveReference} from '@wisp/contracts';
import {useCallback, useEffect, useEffectEvent, useRef, useState} from 'react';
import {toast} from 'sonner';

import {useIsOnline} from '@/hooks/use-connection';
import {HttpError, api, isReportedElsewhere} from '@/utils/api';

import {type TransactionWrite, mayHaveArrived, writeTransactions} from './transaction-writes';

export type CorrectionAttempt<Change> = Change & Required<BankTransactionSaveReference>;

const NOTHING_SAVED_STATUSES = [400, 404, 422];

const saysNothingWasSaved = (error: unknown) =>
  error instanceof HttpError && NOTHING_SAVED_STATUSES.includes(error.status);

export const UNCONFIRMED_SAVE = "Couldn't confirm whether the change was saved";

export class UnconfirmedSaveError extends Error {
  constructor(
    public saveId: string,
    message = UNCONFIRMED_SAVE,
  ) {
    super(message);
  }
}

export function toastSaveFailure(error: unknown, nothingSaved: string) {
  if (error instanceof UnconfirmedSaveError) toast.error(error.message, {id: error.saveId});
  else toast.error(nothingSaved);
}

export const NO_CHANGES = 'No transactions changed';

export type SendOptions = {quiet?: boolean; onLost?: () => void};

export async function sendCorrection<Answer, Change>(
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
    throw new UnconfirmedSaveError(attempt.saveId);
  }
}

// apps/api/docs/corrections-and-undo.md, "A correction sent again": what ends an unconfirmed attempt.
export type AttemptScreen = {
  personsChoice: string;
  rowsCoveredNow: number;
  isControlShown: boolean;
};

const SAME_WHILE_MOUNTED: AttemptScreen = {
  personsChoice: '',
  rowsCoveredNow: 0,
  isControlShown: true,
};

export function useCorrectionAttempt<Change extends object, Answer>(
  send: (attempt: CorrectionAttempt<Change>) => Promise<Answer>,
  screen = SAME_WHILE_MOUNTED,
) {
  const [unconfirmed, setUnconfirmed] = useState<CorrectionAttempt<Change> | null>(null);
  const kept = useRef<{attempt: CorrectionAttempt<Change>; content: string} | null>(null);
  const latestScreen = useRef(screen);
  useEffect(() => {
    latestScreen.current = screen;
  });
  const end = useCallback(() => {
    kept.current = null;
    setUnconfirmed(null);
  }, []);
  useEffect(() => end, [end, screen.personsChoice]);

  const run = async (attempt: CorrectionAttempt<Change>, isRepeat: boolean) => {
    const isKept = () => kept.current?.attempt === attempt;
    const answered = () => {
      if (isRepeat) toast.dismiss(attempt.saveId);
      if (isKept()) end();
    };
    try {
      const answer = await send(attempt);
      answered();
      return answer;
    } catch (error) {
      if (isReportedElsewhere(error)) throw error;
      const isUnconfirmed =
        error instanceof UnconfirmedSaveError || (isRepeat && !saysNothingWasSaved(error));
      if (!isUnconfirmed) {
        answered();
        throw error;
      }
      if (isKept() && latestScreen.current.isControlShown) {
        setUnconfirmed(attempt);
        throw new UnconfirmedSaveError(attempt.saveId, `${UNCONFIRMED_SAVE}. Try again.`);
      }
      if (isKept()) end();
      throw new UnconfirmedSaveError(
        attempt.saveId,
        `${UNCONFIRMED_SAVE}. Check it before you try again.`,
      );
    }
  };
  const repeat = (attempt: CorrectionAttempt<Change>) => run(attempt, true);

  return {
    unconfirmed,
    save: (change: Change) => {
      const content = JSON.stringify([change, screen.rowsCoveredNow]);
      if (unconfirmed && kept.current?.content === content) return repeat(unconfirmed);
      const attempt = {...change, saveId: crypto.randomUUID()};
      setUnconfirmed(null);
      kept.current =
        latestScreen.current.personsChoice === screen.personsChoice ? {attempt, content} : null;
      return run(attempt, false);
    },
    repeat,
    end,
  };
}

export function useSettleOnReconnect<Change>(
  unconfirmed: CorrectionAttempt<Change> | null,
  settle: (attempt: CorrectionAttempt<Change>) => void,
) {
  const isOnline = useIsOnline();
  const onReconnect = useEffectEvent(() => {
    if (unconfirmed) settle(unconfirmed);
  });
  useEffect(() => {
    if (isOnline) onReconnect();
  }, [isOnline]);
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
  screen?: AttemptScreen,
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
  return {...useCorrectionAttempt<Change, Answer>(mutateAsync, screen), isPending};
}
