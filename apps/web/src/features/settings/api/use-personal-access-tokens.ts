import {type QueryClient, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  type CreatedPersonalAccessToken,
  INVALID_PASSWORD_CODE,
  type PersonalAccessToken,
  type PersonalAccessTokenCreateRequest,
} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {HttpError, api} from '@/utils/api';
import {readAgainIfUnconfirmed} from '@/utils/unconfirmed-write';

import {handOverOutsideCache} from './hand-over-outside-cache';

const TOKENS_QUERY_KEY = ['personal-access-tokens'] as const;
const RESOURCE = '/personal-access-tokens';

const readTokensAgain = (queryClient: QueryClient) => () =>
  queryClient.invalidateQueries({queryKey: TOKENS_QUERY_KEY});

export function usePersonalAccessTokens() {
  return useQuery({
    queryKey: TOKENS_QUERY_KEY,
    queryFn: () => api.get<PersonalAccessToken[]>(RESOURCE),
  });
}

export function useCreatePersonalAccessToken(onCreated: (token: string) => void) {
  const readAgain = readTokensAgain(useQueryClient());
  return useMutation<void, HttpError, PersonalAccessTokenCreateRequest>({
    mutationFn: handOverOutsideCache(
      (dto: PersonalAccessTokenCreateRequest) =>
        api.post<CreatedPersonalAccessToken>(RESOURCE, dto, {
          expectUnauthorized: INVALID_PASSWORD_CODE,
          failsInPlace: true,
        }),
      (created) => onCreated(created.token),
    ),
    onSuccess: () => void readAgain(),
    onError: readAgainIfUnconfirmed(readAgain),
  });
}

export function useRevokePersonalAccessToken() {
  const queryClient = useQueryClient();
  return useMutation<void, HttpError, string>({
    mutationFn: async (id) => {
      await api.delete(`${RESOURCE}/${id}`);
    },
    onSuccess: (_data, id) => {
      notice('Access token revoked.');
      queryClient.setQueryData<PersonalAccessToken[]>(TOKENS_QUERY_KEY, (tokens) =>
        tokens?.filter((token) => token.id !== id),
      );
    },
    onError: readAgainIfUnconfirmed(readTokensAgain(queryClient)),
  });
}
