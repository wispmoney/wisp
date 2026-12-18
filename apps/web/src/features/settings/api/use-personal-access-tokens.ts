import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  type CreatedPersonalAccessToken,
  INVALID_PASSWORD_CODE,
  type PersonalAccessToken,
  type PersonalAccessTokenCreateRequest,
} from '@wisp/contracts';
import {toast} from 'sonner';

import {HttpError, api} from '@/utils/api';

import {handOverOutsideCache} from './hand-over-outside-cache';

const TOKENS_QUERY_KEY = ['personal-access-tokens'] as const;
const RESOURCE = '/personal-access-tokens';

export function usePersonalAccessTokens() {
  return useQuery({
    queryKey: TOKENS_QUERY_KEY,
    queryFn: () => api.get<PersonalAccessToken[]>(RESOURCE),
  });
}

export function useCreatePersonalAccessToken(onCreated: (token: string) => void) {
  const queryClient = useQueryClient();
  return useMutation<void, HttpError, PersonalAccessTokenCreateRequest>({
    mutationFn: handOverOutsideCache(
      (dto: PersonalAccessTokenCreateRequest) =>
        api.post<CreatedPersonalAccessToken>(RESOURCE, dto, {
          expectUnauthorized: INVALID_PASSWORD_CODE,
        }),
      (created) => onCreated(created.token),
    ),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: TOKENS_QUERY_KEY});
    },
  });
}

export function useRevokePersonalAccessToken() {
  const queryClient = useQueryClient();
  return useMutation<void, HttpError, string>({
    mutationFn: async (id) => {
      await api.delete(`${RESOURCE}/${id}`);
    },
    onSuccess: (_data, id) => {
      toast.success('Access token revoked.');
      queryClient.setQueryData<PersonalAccessToken[]>(TOKENS_QUERY_KEY, (tokens) =>
        tokens?.filter((token) => token.id !== id),
      );
    },
  });
}
