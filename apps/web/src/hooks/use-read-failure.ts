import type {UseQueryResult} from '@tanstack/react-query';
import {useState} from 'react';

type Read = Pick<UseQueryResult<unknown, Error>, 'data' | 'error'>;

/** TanStack Query: a refetch clears the error of a read that never had data. */
export function useReadFailure({data, error}: Read) {
  const [last, setLast] = useState<Error | null>(null);
  const failure = data === undefined ? (error ?? last) : null;
  if (failure !== last) setLast(failure);
  return failure;
}
