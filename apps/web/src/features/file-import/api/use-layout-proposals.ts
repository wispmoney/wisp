import {queryOptions, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  BankImportCorrectedLayoutProposal,
  BankImportLayout,
  BankImportLayoutProposal,
  ConfirmBankImportLayoutProposalRequest,
  CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';

import {api, errorCode} from '@/utils/api';
import {sendOrFind} from '@/utils/unconfirmed-write';

import type {PickedBankId} from '../utils/picked-bank';
import {bankImportQueryKeys} from './use-bank-imports';

export function useProposeLayout() {
  const {mutateAsync} = useMutation({
    mutationFn: ({
      file,
      bankId,
      signal,
    }: {
      file: File;
      bankId: PickedBankId;
      signal: AbortSignal;
    }) => {
      const form = new FormData();
      form.append('files', file);
      if (bankId) form.append('bankId', bankId);
      return api.post<BankImportLayoutProposal>('/bank-imports/layout-proposals', form, {signal});
    },
  });
  return {proposeLayout: mutateAsync};
}

export function useCorrectLayout() {
  const {mutateAsync} = useMutation({
    mutationFn: ({
      proposalId,
      file,
      mapping,
    }: {
      proposalId: string;
      file: File;
      mapping: CorrectBankImportLayoutProposalRequest;
    }) => {
      const form = new FormData();
      form.append('files', file);
      form.append('mapping', JSON.stringify(mapping));
      return api.post<BankImportCorrectedLayoutProposal>(
        `/bank-imports/layout-proposals/${proposalId}/correct`,
        form,
        {failsInPlace: true},
      );
    },
  });
  return {correctLayout: mutateAsync};
}

export function useConfirmLayout() {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation({
    mutationFn: ({
      proposalId,
      ...request
    }: ConfirmBankImportLayoutProposalRequest & {proposalId: string}) =>
      api.post<BankImportLayout>(`/bank-imports/layout-proposals/${proposalId}/confirm`, request, {
        failsInPlace: true,
      }),
    onSuccess: () => queryClient.invalidateQueries({queryKey: bankImportQueryKeys.layouts}),
  });
  return {confirmLayout: mutateAsync};
}

const readLayouts = () => api.get<BankImportLayout[]>('/bank-imports/layouts');

const bankImportLayoutsQueryOptions = queryOptions({
  queryKey: bankImportQueryKeys.layouts,
  queryFn: readLayouts,
});

export function useBankImportLayouts(enabled: boolean) {
  return useQuery({...bankImportLayoutsQueryOptions, enabled});
}

export function useRemoveLayout() {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation({
    mutationFn: (layoutId: string) =>
      sendOrFind(
        queryClient,
        () =>
          api
            .delete<null>(`/bank-imports/layouts/${layoutId}`, undefined, {failsInPlace: true})
            .catch((error: unknown) => {
              if (errorCode(error, ['layout_not_found'])) return null;
              throw error;
            }),
        async () => ((await readLayouts()).some(({id}) => id === layoutId) ? undefined : null),
      ),
    onSuccess: (_, layoutId) =>
      queryClient.setQueryData<BankImportLayout[]>(bankImportQueryKeys.layouts, (layouts) =>
        layouts?.filter(({id}) => id !== layoutId),
      ),
    onSettled: () => queryClient.invalidateQueries({queryKey: bankImportQueryKeys.layouts}),
  });
  return {removeLayout: mutateAsync};
}
