import {useState} from 'react';

import type {Failure} from '../components/load-failed';

type Read = {isError: boolean; error: unknown; isFetching: boolean; refetch: () => unknown};

// TanStack Query: refetching a query that holds no data resets its error until the fetch settles.
export function useHeldFailure(read: Read, missing: boolean): Failure | undefined {
  const [held, setHeld] = useState<{error: unknown} | null>(null);
  if (read.isError && held?.error !== read.error) setHeld({error: read.error});
  if (!read.isError && held && !(read.isFetching && missing)) setHeld(null);
  const error = read.isError ? read.error : held?.error;
  const failed = read.isError || held !== null;
  return missing && failed ? {error, retry: read.refetch} : undefined;
}
