import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  type DataExport,
  type DataExportCreateRequest,
  INVALID_PASSWORD_CODE,
  type LatestDataExportResponse,
} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {HttpError, api, wasToasted} from '@/utils/api';
import {readAgainIfUnconfirmed} from '@/utils/unconfirmed-write';

const DATA_EXPORT_QUERY_KEY = ['dataExport'] as const;
const BUILDING_POLL_MS = 3000;

export const useLatestDataExport = () =>
  useQuery<DataExport | null, HttpError>({
    queryKey: DATA_EXPORT_QUERY_KEY,
    queryFn: async () => (await api.get<LatestDataExportResponse>('/data-exports/latest')).export,
    refetchInterval: (query) =>
      query.state.data?.status === 'building' ? BUILDING_POLL_MS : false,
  });

export const useStartDataExport = () => {
  const queryClient = useQueryClient();
  return useMutation<DataExport, HttpError, DataExportCreateRequest>({
    mutationFn: (dto) =>
      api.post<DataExport>('/data-exports', dto, {expectUnauthorized: INVALID_PASSWORD_CODE}),
    onSuccess: (started) => queryClient.setQueryData(DATA_EXPORT_QUERY_KEY, started),
    onError: readAgainIfUnconfirmed(() =>
      queryClient.invalidateQueries({queryKey: DATA_EXPORT_QUERY_KEY}),
    ),
  });
};

export const useDownloadDataExport = () =>
  useMutation<void, HttpError, DataExport>({
    mutationFn: ({id, createdAt}) =>
      api.download(`/data-exports/${id}/file`, `wisp-data-${createdAt.slice(0, 10)}.zip`),
    onError: (error) => {
      if (!wasToasted(error)) notice.failure("Couldn't download the file. Try again.");
    },
  });
