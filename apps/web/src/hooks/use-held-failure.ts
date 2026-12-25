import type {FetchStatus} from '@tanstack/react-query';
import {useState} from 'react';

import {NetworkError} from '@/utils/api';

export const OFFLINE = new NetworkError();

export type Failure = {error: unknown; retry: () => unknown};

type ReadState = {
  isError: boolean;
  error: unknown;
  fetchStatus: FetchStatus;
};

export type HeldFailure = {error: unknown; isPressed: boolean};

// TanStack Query: refetching a query that holds no data resets its error until the fetch settles.
export function failureOf(
  {isError, error, fetchStatus}: ReadState,
  held: HeldFailure | null,
): HeldFailure | null {
  const isPressed = fetchStatus !== 'idle' && held !== null && held.isPressed;
  if (fetchStatus === 'paused') return {error: OFFLINE, isPressed};
  if (isError) return {error, isPressed};
  const isHeld = held !== null && (held.isPressed || held.error !== OFFLINE);
  return fetchStatus === 'fetching' && isHeld ? held : null;
}

export function useHeldFailure(
  read: ReadState & {refetch: () => unknown},
  missing: boolean,
  scope = '',
): Failure | undefined {
  const [last, setLast] = useState<{failure: HeldFailure | null; scope: string}>({
    failure: null,
    scope,
  });
  const failure = missing ? failureOf(read, last.scope === scope ? last.failure : null) : null;
  if (
    last.scope !== scope ||
    last.failure?.error !== failure?.error ||
    last.failure?.isPressed !== failure?.isPressed
  )
    setLast({failure, scope});
  if (!failure) return undefined;
  const retry = () => {
    const settled = read.refetch();
    setLast({failure: {...failure, isPressed: true}, scope});
    return settled;
  };
  return {error: failure.error, retry};
}
