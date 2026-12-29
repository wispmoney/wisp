import {queryOptions, skipToken} from '@tanstack/react-query';
import type {BankLogo} from '@wisp/contracts';

import {api} from '@/utils/api';

import {bankQueryKeys} from './query-keys';

export const bankLogoQueryOptions = (metadataUrl: string | undefined) =>
  queryOptions({
    queryKey: bankQueryKeys.bankLogo(metadataUrl),
    queryFn: metadataUrl
      ? () => api.get<BankLogo>(metadataUrl, {expectUnauthorized: true})
      : skipToken,
    staleTime: 24 * 60 * 60_000,
    retry: false,
  });
