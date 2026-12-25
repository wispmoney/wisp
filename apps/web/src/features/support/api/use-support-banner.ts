import {queryOptions, useQuery} from '@tanstack/react-query';
import type {SupportBanner} from '@wisp/contracts';

import {api} from '@/utils/api';

export const SUPPORT_BANNER_QUERY_KEY = ['supportBanner'];

export const supportBannerQueryOptions = queryOptions({
  queryKey: SUPPORT_BANNER_QUERY_KEY,
  queryFn: () => api.get<SupportBanner>('/support-banner'),
  staleTime: 10_000,
  meta: {background: true},
});

export const useSupportBanner = () => useQuery(supportBannerQueryOptions);
