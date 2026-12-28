import {queryOptions, useQuery} from '@tanstack/react-query';
import type {AiAllowance} from '@wisp/contracts';

import {api} from '@/utils/api';

const aiAllowanceQuery = queryOptions({
  queryKey: ['aiAllowance'],
  queryFn: () => api.get<AiAllowance>('/accounts/me/ai-allowance'),
});

export const useAiAllowance = () => useQuery(aiAllowanceQuery);
