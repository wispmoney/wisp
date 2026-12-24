import type {BankTransactionSaveReference} from '@wisp/contracts';
import {useCallback, useEffect, useEffectEvent, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {useIsOnline} from '@/hooks/use-connection';
import {HttpError, api, isReportedElsewhere} from '@/utils/api';

import {mayHaveArrived} from './transaction-writes';

export type CorrectionAttempt<Change> = Change & Required<BankTransactionSaveReference>;

const NOTHING_SAVED_STATUSES = [400, 404, 422];

const saysNothingWasSaved = (error: unknown) =>
  error instanceof HttpError && NOTHING_SAVED_STATUSES.includes(error.status);

export const UNCONFIRMED_SAVE = "Couldn't confirm whether the change was saved";

export const LEFT_UNCONFIRMED = `${UNCONFIRMED_SAVE}. Check it before you try again.`;

export class UnconfirmedSaveError extends Error {
  constructor(
    public saveId: string,
    message = UNCONFIRMED_SAVE,
  ) {
    super(message);
  }
}

export function toastSaveFailure(error: unknown, nothingSaved: string) {
  if (error instanceof UnconfirmedSaveError) notice.failure(error.message, {id: error.saveId});
  else notice.failure(nothingSaved);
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

export function useCorrectionAttempt<Change extends object, Answer>(
  send: (attempt: CorrectionAttempt<Change>) => Promise<Answer>,
) {
  const [unconfirmed, setUnconfirmed] = useState<CorrectionAttempt<Change> | null>(null);
  const kept = useRef<{attempt: CorrectionAttempt<Change>; content: string} | null>(null);
  const end = useCallback(() => {
    kept.current = null;
    setUnconfirmed(null);
  }, []);
  useEffect(() => end, [end]);

  const run = async (attempt: CorrectionAttempt<Change>, isRepeat: boolean) => {
    const isKept = () => kept.current?.attempt === attempt;
    const answered = () => {
      if (isRepeat) notice.close(attempt.saveId);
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
      if (isKept()) {
        setUnconfirmed(attempt);
        throw new UnconfirmedSaveError(attempt.saveId, `${UNCONFIRMED_SAVE}. Try again.`);
      }
      throw new UnconfirmedSaveError(attempt.saveId, LEFT_UNCONFIRMED);
    }
  };
  const repeat = (attempt: CorrectionAttempt<Change>) => run(attempt, true);

  return {
    unconfirmed,
    save: (change: Change) => {
      const content = JSON.stringify(change);
      if (unconfirmed && kept.current?.content === content) return repeat(unconfirmed);
      const attempt = {...change, saveId: crypto.randomUUID()};
      setUnconfirmed(null);
      kept.current = {attempt, content};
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
