import {type QueryClient, type QueryFilters, useQueryClient} from '@tanstack/react-query';
import type {Account} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {SessionChangedError, isReportedElsewhere} from '@/utils/api';
import {HttpError, NetworkError} from '@/utils/request-errors';

export function isUnconfirmed(error: unknown) {
  if (error instanceof NetworkError) return error.sent;
  if (error instanceof SessionChangedError) return false;
  return !(error instanceof HttpError) || error.status >= 500;
}

const STILL_SAVING_MS = 1500;

export async function sendOrFind<Answer>(
  queryClient: QueryClient,
  send: () => Promise<Answer>,
  find: () => Promise<Answer | undefined>,
): Promise<Answer> {
  const accountId = () => queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY)?.id;
  const sender = accountId();
  const assertSameAccount = () => {
    if (accountId() !== sender) throw new SessionChangedError('Account changed');
  };
  try {
    return await send();
  } catch (error) {
    assertSameAccount();
    if (!isUnconfirmed(error)) throw error;
    const unconfirmed = error instanceof NetworkError ? error : new NetworkError(true, true);
    const look = async () => {
      const found = await find().catch((readError: unknown) => {
        assertSameAccount();
        throw isReportedElsewhere(readError) ? readError : unconfirmed;
      });
      assertSameAccount();
      return found;
    };
    const found = await look();
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, STILL_SAVING_MS));
    assertSameAccount();
    const foundLater = await look();
    if (foundLater === undefined) throw unconfirmed;
    return foundLater;
  }
}

type AnswerUse<Answer, Sent> = {
  stores?: (answer: Answer, sent: Sent) => unknown;
  waits?: boolean;
  readsAgainOn?: (error: unknown) => boolean;
};

type StoppedReads = {stoppedReads: boolean};

export function useWritesTo<Answer = unknown, Sent = unknown>(
  written: readonly QueryFilters[],
  {stores, waits = false, readsAgainOn}: AnswerUse<Answer, Sent> = {},
) {
  const queryClient = useQueryClient();
  const readAgain = () =>
    Promise.all(written.map((filters) => queryClient.invalidateQueries(filters)));
  const stopReads = async () => {
    const stoppedReads = written.some((filters) =>
      queryClient
        .getQueryCache()
        .findAll(filters)
        .some(({state}) => state.fetchStatus !== 'idle'),
    );
    await Promise.all(written.map((filters) => queryClient.cancelQueries(filters)));
    return {stoppedReads};
  };

  return {
    onMutate: stopReads,
    onSuccess: async (answer: Answer, sent: Sent, before: StoppedReads) => {
      const {stoppedReads} = await stopReads();
      await stores?.(answer, sent);
      if (stores && !before.stoppedReads && !stoppedReads) return;
      const read = readAgain();
      if (waits) await read;
    },
    onError: (error: unknown, _sent?: Sent, before?: StoppedReads) => {
      if (before?.stoppedReads || isUnconfirmed(error) || readsAgainOn?.(error))
        void stopReads().then(readAgain);
    },
  };
}
