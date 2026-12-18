import type {FetchStatus} from '@tanstack/react-query';

import {NetworkError} from './api';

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
  return {isPending, isError: isError && !(error instanceof NetworkError)};
}
