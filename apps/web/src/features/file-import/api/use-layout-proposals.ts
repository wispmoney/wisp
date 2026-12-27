import {queryOptions, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  BankImportCorrectedLayoutProposal,
  BankImportLayout,
  BankImportLayoutProposal,
  ConfirmBankImportLayoutProposalRequest,
  CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';

import {api} from '@/utils/api';

import type {PickedBankId} from '../utils/picked-bank';
import {bankImportBanksQueryOptions} from './use-bank-import-banks';
import {bankImportQueryKeys} from './use-bank-imports';

export function useProposeLayout() {
  const queryClient = useQueryClient();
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
    onSuccess: ({id}) =>
      queryClient.prefetchQuery({
        ...bankImportBanksQueryOptions(id),
        retry: false,
        meta: {background: true},
      }),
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
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({queryKey: bankImportQueryKeys.layouts}),
        queryClient.invalidateQueries({queryKey: bankImportQueryKeys.banks, refetchType: 'none'}),
      ]),
  });
  return {confirmLayout: mutateAsync};
}

export function useRejectLayout() {
  const {mutateAsync} = useMutation({
    mutationFn: (proposalId: string) =>
      api.post<null>(`/bank-imports/layout-proposals/${proposalId}/reject`),
  });
  return {rejectLayout: mutateAsync};
}

export const bankImportLayoutsQueryOptions = queryOptions({
  queryKey: bankImportQueryKeys.layouts,
  queryFn: () => api.get<BankImportLayout[]>('/bank-imports/layouts'),
});

export function useBankImportLayouts(enabled: boolean) {
  return useQuery({...bankImportLayoutsQueryOptions, enabled});
}

export function useRemoveLayout() {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation({
    mutationFn: (layoutId: string) => api.delete<null>(`/bank-imports/layouts/${layoutId}`),
    onSuccess: (_, layoutId) =>
      queryClient.setQueryData<BankImportLayout[]>(bankImportQueryKeys.layouts, (layouts) =>
        layouts?.filter(({id}) => id !== layoutId),
      ),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({queryKey: bankImportQueryKeys.layouts}),
        queryClient.invalidateQueries({queryKey: bankImportQueryKeys.banks}),
      ]),
  });
  return {removeLayout: mutateAsync};
}
