import {useQuery} from '@tanstack/react-query';
import {OPERATOR_ERROR_CODES, type OperatorErrorCode, type OperatorStats} from '@wisp/contracts';

import {api, errorCode} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

export const operatorQueryKey = (path: string) => ['operator', path] as const;

export function operatorRefusal(error: unknown): OperatorErrorCode | null {
  return errorCode(error, OPERATOR_ERROR_CODES) ?? null;
}

export const operatorQuery = <T>(path: string) => ({
  queryKey: operatorQueryKey(path),
  queryFn: () => api.get<T>(path),
  retry: (failureCount: number, error: HttpError) =>
    !operatorRefusal(error) && ![404, 429].includes(error.status) && failureCount < 2,
});

export const useOperatorStats = () =>
  useQuery<OperatorStats, HttpError>(operatorQuery('/operator/stats'));
