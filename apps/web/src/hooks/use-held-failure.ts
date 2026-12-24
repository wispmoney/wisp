import type {FetchStatus} from '@tanstack/react-query';
import {useState} from 'react';

import {NetworkError} from '@/utils/api';

const OFFLINE = new NetworkError();

export type Failure = {error: unknown; retry: () => unknown};

type Read = {
  isError: boolean;
  error: unknown;
  fetchStatus: FetchStatus;
  refetch: () => unknown;
};

function orOffline({isError, error, fetchStatus}: Read, missing: boolean) {
  const isOffline = missing && fetchStatus === 'paused';
  return {isError: isError || isOffline, error: error ?? (isOffline ? OFFLINE : null)};
}

// TanStack Query: refetching a query that holds no data resets its error until the fetch settles.
export function useHeldFailure(read: Read, missing: boolean, scope = ''): Failure | undefined {
  const {isError, error} = orOffline(read, missing);
  const [held, setHeld] = useState<{error: unknown; scope: string} | null>(null);
  const isRetrying = missing && read.fetchStatus !== 'idle';
  const isHeld = held !== null && held.scope === scope && isRetrying;
  if (isError && error !== null) {
    if (held?.error !== error || held?.scope !== scope) setHeld({error, scope});
  } else if (held && (isError || !isHeld)) setHeld(null);
  if (!missing || !(isError || isHeld)) return undefined;
  return {error: isError ? error : held?.error, retry: read.refetch};
}
