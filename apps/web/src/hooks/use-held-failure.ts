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

// TanStack Query: refetching a query that holds no data resets its error until the fetch settles.
export function useHeldFailure(read: Read, missing: boolean, scope = ''): Failure | undefined {
  const [held, setHeld] = useState<{error: unknown; scope: string} | null>(null);
  const isRetrying = missing && read.fetchStatus !== 'idle';
  const isHeld = held !== null && held.scope === scope && isRetrying;
  if (read.isError && read.error !== null) {
    if (held?.error !== read.error || held?.scope !== scope) setHeld({error: read.error, scope});
  } else if (held && (read.isError || !isHeld)) setHeld(null);
  if (!missing) return undefined;
  if (!read.isError && !isHeld)
    return read.fetchStatus === 'paused' ? {error: OFFLINE, retry: read.refetch} : undefined;
  return {error: read.isError ? read.error : held?.error, retry: read.refetch};
}
