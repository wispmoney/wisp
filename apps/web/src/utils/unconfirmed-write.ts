import {type QueryFilters, useQueryClient} from '@tanstack/react-query';

import {HttpError, NetworkError, SessionChangedError} from '@/utils/api';

export function isUnconfirmed(error: unknown) {
  if (error instanceof NetworkError) return error.sent;
  if (error instanceof SessionChangedError) return false;
  return !(error instanceof HttpError) || error.status >= 500;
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
