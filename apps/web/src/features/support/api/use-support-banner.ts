import {useQuery} from '@tanstack/react-query';
import type {SupportBanner} from '@wisp/contracts';

import {api} from '@/utils/api';

export const SUPPORT_BANNER_QUERY_KEY = ['supportBanner'];

/** The operator's notice, read logged in or out. */
export const useSupportBanner = () =>
  useQuery({
    queryKey: SUPPORT_BANNER_QUERY_KEY,
    queryFn: () => api.get<SupportBanner>('/support-banner'),
  });
