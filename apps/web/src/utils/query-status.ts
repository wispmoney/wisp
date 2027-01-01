import type {FetchStatus} from '@tanstack/react-query';

import {NetworkError} from './request-errors';

type QueryResult = {
  data: unknown;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  fetchStatus: FetchStatus;
};

export function savedDataStatus({data, isPending, isError, error, fetchStatus}: QueryResult) {
  const isPaused = fetchStatus === 'paused';
  if (data === undefined) return {isPending: isPending && !isPaused, isError: isError || isPaused};
  const isShownAsOffline = error instanceof NetworkError && !error.wispAnswers;
  return {isPending, isError: isError && !isShownAsOffline};
}
