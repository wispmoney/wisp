import {queryOptions, useQuery} from '@tanstack/react-query';
import type {Session} from '@wisp/contracts';

import {api} from '@/utils/api';

import {SESSIONS_QUERY_KEY} from './query-keys';

const sessionsQuery = queryOptions({
  queryKey: SESSIONS_QUERY_KEY,
  queryFn: () => api.get<Session[]>('/auth/sessions'),
});

export const useGetSessions = () => useQuery(sessionsQuery);
