import {type QueryClient, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionBulkTagResult,
  BankTransactionBulkTagUpdate,
  BankTransactionNoteUpdate,
  BankTransactionTagsUpdate,
  BankTransactionTotals,
  Tag,
  TagMergeRequest,
  TagSaveRequest,
  TagUpdateRequest,
  TagWithCount,
} from '@wisp/contracts';

import {HttpError, api, wasToasted} from '@/utils/api';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {dashboardQueryKeys} from './aggregate-query-keys';
import {appendBankTransactionFilterParams} from './bank-transaction-filter-params';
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

const tagTotals = ({queryKey}: {queryKey: readonly unknown[]}) =>
  queryKey[1] === 'tag-monthly-totals';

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
      predicate: (query) =>
        query.queryKey[1] === 'list-totals' ||
        query.queryKey[1] === 'day-totals' ||
        tagTotals(query),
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
        queryClient.invalidateQueries({queryKey: dashboardQueryKeys.root, predicate: tagTotals}),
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

/** What to tell the owner when creating or saving a tag failed, or null when the api wrapper already told them. */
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

export const useUpdateTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<Tag, HttpError, TagUpdateRequest & {id: Tag['id']}>({
    mutationFn: ({id, ...body}) => api.patch<Tag>(`/tags/${id}`, body satisfies TagUpdateRequest),
    onSuccess: () => refreshTagged(queryClient),
  });
  return {updateTag: mutateAsync, isPending};
};

export const useMergeTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    TagWithCount,
    HttpError,
    TagMergeRequest & {id: Tag['id']}
  >({
    mutationFn: ({id, intoTagId}) =>
      api.post<TagWithCount>(`/tags/${id}/merge`, {intoTagId} satisfies TagMergeRequest),
    onSuccess: () => refreshTagged(queryClient),
  });
  return {mergeTag: mutateAsync, isPending};
};

export const useDeleteTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, Tag['id']>({
    mutationFn: (id) => api.delete<void>(`/tags/${id}`),
    onSuccess: () => refreshTagged(queryClient),
  });
  return {deleteTag: mutateAsync, isPending};
};

/**
 * How many transactions carry both tags, or undefined until known: a tag filter matches rows with any of its tags,
 * so rows with either tag less the two tags' own counts.
 */
export function useTransactionsWithBoth(tags: readonly [TagWithCount, TagWithCount] | null) {
  const filters: BankTransactionFilterParams = {tagIds: tags ? tags.map(({id}) => id) : []};
  const {data} = useQuery({
    queryKey: dashboardQueryKeys.listTotals(filters),
    queryFn: () =>
      api.get<BankTransactionTotals>(
        `/bank-transactions/totals?${appendBankTransactionFilterParams(new URLSearchParams(), filters)}`,
      ),
    enabled: !!tags,
  });
  if (!tags || !data) return undefined;
  return Math.max(0, tags[0].transactionCount + tags[1].transactionCount - data.count);
}
