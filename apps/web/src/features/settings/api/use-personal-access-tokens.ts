import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  type CreatedPersonalAccessToken,
  INVALID_PASSWORD_CODE,
  type PersonalAccessToken,
  type PersonalAccessTokenCreateRequest,
} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {handOverOutsideCache} from './hand-over-outside-cache';
import {TOKENS_QUERY_KEY} from './query-keys';

const RESOURCE = '/personal-access-tokens';

export function usePersonalAccessTokens() {
  return useQuery({
    queryKey: TOKENS_QUERY_KEY,
    queryFn: () => api.get<PersonalAccessToken[]>(RESOURCE),
  });
}

export function useCreatePersonalAccessToken(onCreated: (token: string) => void) {
  const writes = useWritesTo<void, PersonalAccessTokenCreateRequest>([
    {queryKey: TOKENS_QUERY_KEY},
  ]);
  return useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: handOverOutsideCache(
      (dto: PersonalAccessTokenCreateRequest) =>
        api.post<CreatedPersonalAccessToken>(RESOURCE, dto, {
          expectUnauthorized: INVALID_PASSWORD_CODE,
          failsInPlace: true,
        }),
      (created) => onCreated(created.token),
    ),
  });
}

export function useRevokePersonalAccessToken() {
  const queryClient = useQueryClient();
  const writes = useWritesTo<void, string>([{queryKey: TOKENS_QUERY_KEY}], {
    stores: (_answer, id) => {
      notice('Access token revoked.');
      queryClient.setQueryData<PersonalAccessToken[]>(TOKENS_QUERY_KEY, (tokens) =>
        tokens?.filter((token) => token.id !== id),
      );
    },
  });
  return useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: async (id: string) => {
      await api.delete(`${RESOURCE}/${id}`);
    },
  });
}
