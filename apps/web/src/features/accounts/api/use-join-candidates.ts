import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BankAccountJoinCandidate} from '@wisp/contracts';

import {api} from '@/utils/api';

export const JOIN_CANDIDATES_KEY = ['bank-account-join-candidates'] as const;

export const joinCandidatesQueryOptions = queryOptions({
  queryKey: JOIN_CANDIDATES_KEY,
  queryFn: () => api.get<BankAccountJoinCandidate[]>('/bank-connections/join-candidates'),
});

export function useJoinCandidates(enabled: boolean) {
  return useQuery({...joinCandidatesQueryOptions, enabled}).data;
}
