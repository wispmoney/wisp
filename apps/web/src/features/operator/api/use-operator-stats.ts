import {useQuery} from '@tanstack/react-query';
import {OPERATOR_ERROR_CODES, type OperatorErrorCode, type OperatorStats} from '@wisp/contracts';

import {HttpError, api, errorCode} from '@/utils/api';

export const operatorQueryKey = (path: string) => ['operator', path] as const;

/** A read of an operator path, keyed by that path. */
export const operatorQuery = <T>(path: string) => ({
  queryKey: operatorQueryKey(path),
  queryFn: () => api.get<T>(path),
});

/** Why the API refused the stats to this session, or null for any other failure. */
export function operatorRefusal(error: unknown): OperatorErrorCode | null {
  return error instanceof HttpError && error.status === 403
    ? (errorCode(error, OPERATOR_ERROR_CODES) ?? null)
    : null;
}

export const useOperatorStats = () =>
  useQuery<OperatorStats, HttpError>({
    ...operatorQuery<OperatorStats>('/operator/stats'),
    retry: (failureCount, error) => !operatorRefusal(error) && failureCount < 2,
  });
