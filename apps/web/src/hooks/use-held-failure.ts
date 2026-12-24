import type {FetchStatus} from '@tanstack/react-query';
import {useState} from 'react';

export type Failure = {error: unknown; retry: () => unknown};

type Read = {
  isError: boolean;
  error: unknown;
  fetchStatus: FetchStatus;
  refetch: () => unknown;
};

// TanStack Query: refetching a query that holds no data resets its error until the fetch settles.
export function useHeldFailure(read: Read, missing: boolean, scope = ''): Failure | undefined {
  const [held, setHeld] = useState<{error: unknown; scope: string} | null>(null);
  const retrying = missing && read.fetchStatus !== 'idle';
  if (read.isError && (held?.error !== read.error || held?.scope !== scope))
    setHeld({error: read.error, scope});
  if (!read.isError && held && (held.scope !== scope || !retrying)) setHeld(null);
  const error = read.isError ? read.error : held?.error;
  const failed = read.isError || held !== null;
  return missing && failed ? {error, retry: read.refetch} : undefined;
}
