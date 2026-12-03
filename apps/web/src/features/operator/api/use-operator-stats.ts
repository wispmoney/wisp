import {useQuery} from '@tanstack/react-query';
import type {OperatorErrorCode, OperatorStats} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

export const OPERATOR_STATS_QUERY_KEY = ['operatorStats'];

const OPERATOR_REFUSALS: readonly string[] = [
  'not_operator',
  'operator_two_factor_off',
  'operator_two_factor_session',
] satisfies OperatorErrorCode[];

/** Why the API refused the stats to this session, or null for any other failure. */
export function operatorRefusal(error: unknown): OperatorErrorCode | null {
  return error instanceof HttpError &&
    error.status === 403 &&
    OPERATOR_REFUSALS.includes(error.code ?? '')
    ? (error.code as OperatorErrorCode)
    : null;
}

export const useOperatorStats = () =>
  useQuery<OperatorStats, HttpError>({
    queryKey: OPERATOR_STATS_QUERY_KEY,
    queryFn: () => api.get<OperatorStats>('/operator/stats'),
    retry: (failureCount, error) => !operatorRefusal(error) && failureCount < 2,
  });
