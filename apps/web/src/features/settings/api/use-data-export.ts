import {
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type DataExport,
  type DataExportCreateRequest,
  INVALID_PASSWORD_CODE,
  type LatestDataExportResponse,
} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {api, wasToasted} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';
import {useWritesTo} from '@/utils/unconfirmed-write';

const DATA_EXPORT_QUERY_KEY = ['dataExport'] as const;
const BUILDING_POLL_MS = 3000;

const latestDataExportQuery = queryOptions({
  queryKey: DATA_EXPORT_QUERY_KEY,
  queryFn: async () => (await api.get<LatestDataExportResponse>('/data-exports/latest')).export,
  refetchInterval: (query) => (query.state.data?.status === 'building' ? BUILDING_POLL_MS : false),
});

export const useLatestDataExport = () => useQuery(latestDataExportQuery);

export const START_EXPORT_KEY = ['data-export', 'start'];

export const useStartDataExport = () => {
  const queryClient = useQueryClient();
  const writes = useWritesTo<DataExport>([{queryKey: DATA_EXPORT_QUERY_KEY}], {
    stores: (started) => queryClient.setQueryData(DATA_EXPORT_QUERY_KEY, started),
  });
  const isPending = useIsMutating({mutationKey: START_EXPORT_KEY}) > 0;
  const {mutateAsync: startExport} = useMutation({
    ...writes,
    mutationKey: START_EXPORT_KEY,
    mutationFn: (dto: DataExportCreateRequest) =>
      api.post<DataExport>('/data-exports', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
        failsInPlace: true,
      }),
  });
  return {startExport, isPending};
};

export const useDownloadDataExport = () =>
  useMutation<void, HttpError, DataExport>({
    mutationFn: ({id, createdAt}) =>
      api.download(`/data-exports/${id}/file`, `wisp-data-${createdAt.slice(0, 10)}.zip`),
    onError: (error) => {
      if (!wasToasted(error)) notice.failure("Couldn't download the file. Try again.");
    },
  });
