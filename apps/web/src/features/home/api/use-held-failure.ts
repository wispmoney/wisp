import {useState} from 'react';

import type {Failure} from '../components/load-failed';

type Read = {isError: boolean; error: unknown; isFetching: boolean; refetch: () => unknown};

// TanStack Query: refetching a query that holds no data resets its error until the fetch settles.
export function useHeldFailure(read: Read, missing: boolean, scope = ''): Failure | undefined {
  const [held, setHeld] = useState<{error: unknown; scope: string} | null>(null);
  if (read.isError && (held?.error !== read.error || held?.scope !== scope))
    setHeld({error: read.error, scope});
  if (!read.isError && held && (held.scope !== scope || !(read.isFetching && missing)))
    setHeld(null);
  const kept = held?.scope === scope ? held : null;
  const error = read.isError ? read.error : kept?.error;
  const failed = read.isError || kept !== null;
  return missing && failed ? {error, retry: read.refetch} : undefined;
}
