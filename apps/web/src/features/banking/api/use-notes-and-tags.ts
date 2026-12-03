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

import {HttpError, api, wasToasted} from '@/utils/api';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {dashboardQueryKeys} from './aggregate-query-keys';
import {replaceListedTransaction} from './listed-transactions';
import {bankQueryKeys} from './query-keys';

const tagQueryKeys = {all: ['tags'] as const};

export const useGetTags = () => {
  const query = useQuery({
    queryKey: tagQueryKeys.all,
    queryFn: () => api.get<TagWithCount[]>('/tags'),
  });
  const {data: tags, isPending, isError, error, refetch} = query;
  return {tags, isPending, isError, error, refetch};
};

/** Lists and their totals whose filters `filteredBy` matches. */
function refreshFiltered(
  queryClient: QueryClient,
  filteredBy: (filters: BankTransactionFilterParams) => boolean,
) {
  const matches = ({queryKey}: {queryKey: readonly unknown[]}) => {
    const filters = queryKey[2] as BankTransactionFilterParams | undefined;
    return !!filters && filteredBy(filters);
  };
  return Promise.all([
    queryClient.invalidateQueries({queryKey: bankQueryKeys.transactionsRoot, predicate: matches}),
    queryClient.invalidateQueries({
      queryKey: dashboardQueryKeys.root,
      predicate: (query) =>
        (query.queryKey[1] === 'list-totals' || query.queryKey[1] === 'day-totals') &&
        matches(query),
    }),
  ]);
}

const searches = (filters: BankTransactionFilterParams) => !!filters.search?.trim();
const filtersByTag = (filters: BankTransactionFilterParams) => !!filters.tagIds?.length;

/** Puts the saved row in its details and every cached list that shows it. */
function showSavedTransaction(queryClient: QueryClient, updated: BankTransaction) {
  queryClient.setQueryData(bankQueryKeys.transaction(updated.id), updated);
  replaceListedTransaction(queryClient, updated);
}

/** A tag change moves rows in or out of lists filtered by it, and their totals. */
function refreshTagged(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({queryKey: tagQueryKeys.all}),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.transactionsRoot}),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.transactionRoot}),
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
    onSuccess: async (updated) => {
      showSavedTransaction(queryClient, updated);
      // Search matches notes.
      await refreshFiltered(queryClient, searches);
    },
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
    onSuccess: async (updated) => {
      showSavedTransaction(queryClient, updated);
      // Tag counts change too.
      await Promise.all([
        queryClient.invalidateQueries({queryKey: tagQueryKeys.all}),
        refreshFiltered(queryClient, filtersByTag),
      ]);
    },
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

/** What to tell the owner when creating or renaming a tag failed, or null when the api wrapper already told them. */
export function tagSaveFailure(error: unknown, otherFailure: string): string | null {
  if (error instanceof HttpError && error.status === 409)
    return 'You already have a tag with this name.';
  return wasToasted(error) ? null : otherFailure;
}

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
