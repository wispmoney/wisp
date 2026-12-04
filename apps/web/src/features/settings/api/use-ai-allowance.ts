import {useQuery} from '@tanstack/react-query';
import type {AiAllowance} from '@wisp/contracts';

import {api} from '@/utils/api';

export const AI_ALLOWANCE_QUERY_KEY = ['aiAllowance'] as const;

export const useAiAllowance = () =>
  useQuery<AiAllowance>({
    queryKey: AI_ALLOWANCE_QUERY_KEY,
    queryFn: () => api.get<AiAllowance>('/accounts/me/ai-allowance'),
  });
