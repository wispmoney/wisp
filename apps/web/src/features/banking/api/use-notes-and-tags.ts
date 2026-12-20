import {
  type QueryClient,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionBulkTagResult,
  BankTransactionBulkTagUpdate,
  BankTransactionNoteUpdate,
  BankTransactionTagsUpdate,
  Tag,
  TagMergeRequest,
  TagSaveRequest,
  TagUpdateRequest,
  TagWithCount,
} from '@wisp/contracts';

import {HttpError, api, wasToasted} from '@/utils/api';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {dashboardQueryKeys} from './aggregate-query-keys';
import {replaceListedTransaction} from './listed-transactions';
import {bankQueryKeys} from './query-keys';
import {listTotalsQueryOptions} from './use-bank-transaction-ledger';

const tagQueryKeys = {all: ['tags'] as const};

export const useGetTags = () => {
  const query = useQuery({
    queryKey: tagQueryKeys.all,
    queryFn: () => api.get<TagWithCount[]>('/tags'),
  });
  const {data: tags, isPending, isError, error, refetch} = query;
  return {tags, isPending, isError, error, refetch};
};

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

const tagTotals = ({queryKey}: {queryKey: readonly unknown[]}) => queryKey[1] === 'tag-spending';

const searches = (filters: BankTransactionFilterParams) => !!filters.search?.trim();
const filtersByTag = (filters: BankTransactionFilterParams) => !!filters.tagIds?.length;

function showSavedTransaction(queryClient: QueryClient, updated: BankTransaction) {
  queryClient.setQueryData(bankQueryKeys.transaction(updated.id), updated);
  replaceListedTransaction(queryClient, updated);
}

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

export const NOTE_UPDATE_KEY = ['bank-transaction-note'] as const;
export const TAGS_UPDATE_KEY = ['bank-transaction-tags'] as const;

export const useUpdateNote = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    HttpError,
    BankTransactionNoteUpdate & {id: BankTransaction['id']}
  >({
    mutationKey: NOTE_UPDATE_KEY,
    mutationFn: ({id, note}) =>
      api.patch<BankTransaction>(`/bank-transactions/${id}/note`, {
        note,
      } satisfies BankTransactionNoteUpdate),
    onSuccess: (updated) => {
      showSavedTransaction(queryClient, updated);
      void refreshFiltered(queryClient, searches);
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
    mutationKey: TAGS_UPDATE_KEY,
    mutationFn: ({id, tagIds}) =>
      api.put<BankTransaction>(`/bank-transactions/${id}/tags`, {
        tagIds,
      } satisfies BankTransactionTagsUpdate),
    onSuccess: (updated) => {
      showSavedTransaction(queryClient, updated);
      void queryClient.invalidateQueries({queryKey: tagQueryKeys.all});
      void queryClient.invalidateQueries({queryKey: dashboardQueryKeys.root, predicate: tagTotals});
      void refreshFiltered(queryClient, filtersByTag);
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

const UPDATE_TAG_KEY = ['tags', 'update'];
const MERGE_TAG_KEY = ['tags', 'merge'];
const DELETE_TAG_KEY = ['tags', 'delete'];

const changedTag = (variables: unknown) =>
  typeof variables === 'string' ? variables : (variables as {id?: Tag['id']} | undefined)?.id;

export const useTagChanging = (id: Tag['id'], action?: 'update' | 'merge' | 'delete') =>
  useIsMutating({
    predicate: (mutation) => {
      const [scope, kind] = mutation.options.mutationKey ?? [];
      return (
        scope === 'tags' &&
        (action === undefined || kind === action) &&
        changedTag(mutation.state.variables) === id
      );
    },
  }) > 0;

export const useUpdateTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation<Tag, HttpError, TagUpdateRequest & {id: Tag['id']}>({
    mutationKey: UPDATE_TAG_KEY,
    mutationFn: ({id, ...body}) => api.patch<Tag>(`/tags/${id}`, body satisfies TagUpdateRequest),
    onSuccess: () => refreshTagged(queryClient),
  });
  return {updateTag: mutateAsync};
};

export const useMergeTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation<TagWithCount, HttpError, TagMergeRequest & {id: Tag['id']}>({
    mutationKey: MERGE_TAG_KEY,
    mutationFn: ({id, intoTagId}) =>
      api.post<TagWithCount>(`/tags/${id}/merge`, {intoTagId} satisfies TagMergeRequest),
    onSuccess: () => refreshTagged(queryClient),
  });
  return {mergeTag: mutateAsync};
};

export const useDeleteTag = () => {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation<void, HttpError, Tag['id']>({
    mutationKey: DELETE_TAG_KEY,
    mutationFn: (id) => api.delete<void>(`/tags/${id}`),
    onSuccess: () => refreshTagged(queryClient),
  });
  return {deleteTag: mutateAsync};
};

export function useTransactionsWithBoth(tags: readonly [TagWithCount, TagWithCount] | null) {
  const query = useQuery({
    ...listTotalsQueryOptions({tagIds: tags ? tags.map(({id}) => id) : []}),
    enabled: !!tags,
  });
  const count =
    tags && query.data
      ? Math.max(0, tags[0].transactionCount + tags[1].transactionCount - query.data.count)
      : undefined;
  return {count, isLoading: query.isLoading, error: query.error, refetch: query.refetch};
}
