import {
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type AddBankImportNeverSentRowsRequest,
  BANK_IMPORT_MAX_ROWS_PER_ADD,
  type BankImportNeverSentKind,
  type BankImportNeverSentRow,
  type BankImportSummary,
} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {api, isReportedElsewhere} from '@/utils/api';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

import {neverSentCount, rowsOfKind} from '../utils/never-sent-rows';
import {bankImportQueryKeys, storeImportSummary} from './use-bank-imports';

const readNeverSentRows = (importId: string) =>
  api.get<BankImportNeverSentRow[]>(`/bank-imports/${importId}/never-sent-rows`);

const neverSentRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: bankImportQueryKeys.neverSentRows(importId),
    queryFn: () => readNeverSentRows(importId),
    staleTime: Infinity,
    gcTime: 0,
  });

export const useBankImportNeverSentRows = (importId: string) =>
  useQuery(neverSentRowsQueryOptions(importId));

const addKey = (importId: string) => [...bankImportQueryKeys.neverSentRows(importId), 'add'];

export const useIsAddingNeverSentRows = (importId: string) =>
  useIsMutating({mutationKey: addKey(importId)}) > 0;

export function useAddNeverSentRows(importId: string, kind: BankImportNeverSentKind) {
  const queryClient = useQueryClient();
  const {queryKey} = neverSentRowsQueryOptions(importId);
  const keep = (isLeft: (id: string) => boolean) =>
    queryClient.setQueryData(queryKey, (rows) => rows?.filter(({id}) => isLeft(id)));
  const {mutateAsync} = useMutation({
    mutationKey: addKey(importId),
    onMutate: () => queryClient.cancelQueries({queryKey}),
    mutationFn: async ({
      rowIds,
      onMissed,
    }: {
      rowIds: string[];
      onMissed: (count: number) => void;
    }) => {
      let leftOnServer = 0;
      for (let start = 0; start < rowIds.length; start += BANK_IMPORT_MAX_ROWS_PER_ADD) {
        const sent = new Set(rowIds.slice(start, start + BANK_IMPORT_MAX_ROWS_PER_ADD));
        try {
          const summary = await api.post<BankImportSummary>(
            `/bank-imports/${importId}/never-sent-rows/add`,
            {rowIds: [...sent]} satisfies AddBankImportNeverSentRowsRequest,
            {failsInPlace: true},
          );
          storeImportSummary(queryClient, summary);
          keep((id) => !sent.has(id));
          leftOnServer = neverSentCount(summary, kind);
        } catch (error) {
          const rows = await readNeverSentRows(importId).catch((readError: unknown) => {
            throw isReportedElsewhere(readError) ? readError : error;
          });
          const left = new Set(rows.map(({id}) => id));
          keep((id) => left.has(id));
          const missed = rowIds.filter((id) => left.has(id));
          if (missed.some((id) => sent.has(id))) {
            onMissed(missed.length);
            throw isUnconfirmed(error) ? new Error('The rows were not added.') : error;
          }
          leftOnServer = rowsOfKind(rows, kind).length;
        }
      }
      return leftOnServer;
    },
    onSettled: async () => {
      void invalidateAfterImportChange(queryClient);
      await queryClient.cancelQueries({queryKey});
      void queryClient.invalidateQueries({queryKey});
    },
  });
  return {addNeverSentRows: mutateAsync};
}
