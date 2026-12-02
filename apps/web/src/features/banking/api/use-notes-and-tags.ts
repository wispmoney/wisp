import {type QueryClient, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionBulkTagResult,
  BankTransactionBulkTagUpdate,
  BankTransactionNoteUpdate,
  BankTransactionTagsUpdate,
  Tag,
  TagSaveRequest,
  TagWithCount,
} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {type CachedTransactionList, mapListedPages} from './listed-transactions';
import {bankQueryKeys} from './query-keys';

export const tagQueryKeys = {all: ['tags'] as const};

export const useGetTags = () => {
  const query = useQuery({
    queryKey: tagQueryKeys.all,
    queryFn: () => api.get<TagWithCount[]>('/tags'),
  });
  const {data: tags, isPending, isError, error, refetch} = query;
  return {tags, isPending, isError, error, refetch};
};

/** Puts the saved row in every cached list and its details, then reads the lists, their totals and the tags again. */
async function showSavedTransaction(queryClient: QueryClient, updated: BankTransaction) {
  queryClient.setQueryData(bankQueryKeys.transaction(updated.id), updated);
  for (const [queryKey, current] of queryClient.getQueriesData<CachedTransactionList>({
    queryKey: bankQueryKeys.transactionsRoot,
  })) {
    if (!current) continue;
    queryClient.setQueryData<CachedTransactionList>(
      queryKey,
      mapListedPages(current, (page) => ({
        ...page,
        transactions: page.transactions.map((transaction) =>
          transaction.id === updated.id ? updated : transaction,
        ),
      })),
    );
  }
  await refreshTagged(queryClient, {exceptTransactionId: updated.id});
}

/** A tag change moves rows in or out of lists filtered by it, and their totals. */
function refreshTagged(
  queryClient: QueryClient,
  {exceptTransactionId}: {exceptTransactionId?: string} = {},
) {
  return Promise.all([
    queryClient.invalidateQueries({queryKey: tagQueryKeys.all}),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.transactionsRoot}),
    queryClient.invalidateQueries({
      queryKey: bankQueryKeys.transactionRoot,
      predicate: ({queryKey}) => queryKey[1] !== exceptTransactionId,
    }),
    queryClient.invalidateQueries({
      queryKey: dashboardQueryKeys.root,
      predicate: ({queryKey}) => queryKey[1] === 'list-totals' || queryKey[1] === 'day-totals',
    }),
  ]);
}

export const useUpdateNote = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    HttpError,
    BankTransactionNoteUpdate & {id: BankTransaction['id']}
  >({
    mutationFn: ({id, note}) =>
      api.patch<BankTransaction>(`/bank-transactions/${id}/note`, {
        note,
      } satisfies BankTransactionNoteUpdate),
    onSuccess: (updated) => showSavedTransaction(queryClient, updated),
  });
  return {updateNote: mutateAsync, isPending};
};

export const useUpdateTransactionTags = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    HttpError,
    BankTransactionTagsUpdate & {id: BankTransaction['id']}
  >({
    mutationFn: ({id, tagIds}) =>
      api.put<BankTransaction>(`/bank-transactions/${id}/tags`, {
        tagIds,
      } satisfies BankTransactionTagsUpdate),
    onSuccess: (updated) => showSavedTransaction(queryClient, updated),
  });
  return {updateTransactionTags: mutateAsync, isPending};
};

export const useBulkTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransactionBulkTagResult,
    HttpError,
    BankTransactionBulkTagUpdate
  >({
    mutationFn: (body) =>
      api.patch<BankTransactionBulkTagResult>('/bank-transactions/bulk-tag', body),
    onSuccess: () => refreshTagged(queryClient),
  });
  return {bulkTag: mutateAsync, isPending};
};

export const useCreateTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<Tag, HttpError, TagSaveRequest>({
    mutationFn: (body) => api.post<Tag>('/tags', body),
    onSuccess: () => queryClient.invalidateQueries({queryKey: tagQueryKeys.all}),
  });
  return {createTag: mutateAsync, isPending};
};

export const useRenameTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<Tag, HttpError, TagSaveRequest & {id: Tag['id']}>({
    mutationFn: ({id, name}) => api.patch<Tag>(`/tags/${id}`, {name} satisfies TagSaveRequest),
    // Rows show the tag by name.
    onSuccess: () => refreshTagged(queryClient),
  });
  return {renameTag: mutateAsync, isPending};
};

export const useDeleteTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, Tag['id']>({
    mutationFn: (id) => api.delete<void>(`/tags/${id}`),
    onSuccess: () => refreshTagged(queryClient),
  });
  return {deleteTag: mutateAsync, isPending};
};
