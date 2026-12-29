import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BankAccountJoinCandidate} from '@wisp/contracts';

import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {api} from '@/utils/api';

export const joinCandidatesQueryOptions = queryOptions({
  queryKey: bankQueryKeys.joinCandidates,
  queryFn: () => api.get<BankAccountJoinCandidate[]>('/bank-connections/join-candidates'),
});

export function useJoinCandidates(enabled: boolean) {
  return useQuery({...joinCandidatesQueryOptions, enabled}).data;
}
