import {
  queryOptions,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type CreatedPersonalAccessToken,
  INVALID_PASSWORD_CODE,
  PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES,
  type PersonalAccessToken,
  type PersonalAccessTokenCreateRequest,
} from '@wisp/contracts';
import {isFuture} from 'date-fns';

import {notice} from '@/components/core/notice';
import {api, errorCode} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {handOverOutsideCache} from './hand-over-outside-cache';
import {TOKENS_QUERY_KEY} from './query-keys';

const RESOURCE = '/personal-access-tokens';

const tokensQueryOptions = queryOptions({
  queryKey: TOKENS_QUERY_KEY,
  queryFn: () => api.get<PersonalAccessToken[]>(RESOURCE),
});

export const usePersonalAccessTokens = () => useQuery(tokensQueryOptions);

export function useMayHaveWorkingToken() {
  const {data, isError, fetchStatus} = usePersonalAccessTokens();
  if (!data || isError || fetchStatus !== 'idle') return true;
  return data.some(({expiresAt}) => expiresAt === null || isFuture(new Date(expiresAt)));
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

const REVOKE_KEY = ['personal-access-tokens', 'revoke'];
const alreadyGone = (error: unknown) => errorCode(error, ['access_token_not_found']);

export function useRevokePersonalAccessToken() {
  const queryClient = useQueryClient();
  const takeOut = (id: string) =>
    queryClient.setQueryData<PersonalAccessToken[]>(TOKENS_QUERY_KEY, (tokens) =>
      tokens?.filter((token) => token.id !== id),
    );
  const writes = useWritesTo<void, string>([{queryKey: TOKENS_QUERY_KEY}], {
    stores: (_answer, id) => {
      notice('Access token deleted.');
      takeOut(id);
    },
  });
  const running = useMutationState({
    filters: {mutationKey: REVOKE_KEY, status: 'pending'},
    select: ({state}) => state.variables,
  });
  const {mutateAsync} = useMutation({
    ...writes,
    mutationKey: REVOKE_KEY,
    meta: {savesChange: true},
    mutationFn: async (id: string) => {
      await api.delete(`${RESOURCE}/${id}`, undefined, {failsInPlace: true});
    },
    onError: (error, id, before) => {
      const refusal = alreadyGone(error);
      if (refusal) {
        notice.failure(PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES[refusal]);
        takeOut(id);
        void queryClient.invalidateQueries({queryKey: TOKENS_QUERY_KEY});
      } else writes.onError(error, id, before);
    },
  });
  const revokeToken = async (id: string) => {
    try {
      await mutateAsync(id);
    } catch (error) {
      if (!alreadyGone(error)) throw error;
    }
  };
  return {revokeToken, isRevoking: (id: string) => running.includes(id)};
}
