import {
  type QueryClient,
  type QueryFilters,
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type BankTransaction,
  type BankTransactionNoteUpdate,
  type BankTransactionTagsUpdate,
  TAG_ERROR_MESSAGES,
  type Tag,
  type TagMergeRequest,
  type TagSaveRequest,
  type TagUpdateRequest,
  type TagWithCount,
} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {useHeldFailure} from '@/hooks/use-held-failure';
import {HttpError, NetworkError, api, errorCode, wasToasted} from '@/utils/api';
import {isUnconfirmed, useWritesTo} from '@/utils/unconfirmed-write';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {dashboardQueryKeys} from './aggregate-query-keys';
import {noteMerge, noteNewTag, noteTags} from './gone-tags';
import {bankQueryKeys} from './query-keys';
import {recurringQueryKeys} from './recurring-query-keys';
import {SIGNED_LISTS} from './signed-lists';
import {writeTransactions} from './transaction-writes';
import {listTotalsQueryOptions} from './use-bank-transaction-ledger';

const tagQueryKeys = {all: ['tags'] as const};

const readTags = (options?: {failsInPlace: boolean}) => api.get<TagWithCount[]>('/tags', options);

const tagsQueryOptions = queryOptions({
  queryKey: tagQueryKeys.all,
  queryFn: () => readTags(),
});

export const useGetTags = () => {
  const {
    data: tags,
    isPlaceholderData,
    isPending,
    isError,
    isFetched,
    error,
    fetchStatus,
    dataUpdatedAt,
    refetch,
  } = useQuery(tagsQueryOptions);
  useEffect(() => {
    if (tags) noteTags(tags, dataUpdatedAt);
  }, [tags, dataUpdatedAt]);
  return {
    tags,
    isPlaceholderData,
    isPending,
    isError,
    isFetched,
    error,
    fetchStatus,
    dataUpdatedAt,
    refetch,
  };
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

const SIGNED: readonly QueryFilters[] = [...SIGNED_LISTS, recurringQueryKeys.allPayments()].map(
  (queryKey) => ({queryKey}),
);
const refreshSigned = (queryClient: QueryClient) =>
  Promise.all(SIGNED.map((filters) => queryClient.invalidateQueries(filters)));

const tagTotals = ({queryKey}: {queryKey: readonly unknown[]}) => queryKey[1] === 'tag-spending';

const searches = (filters: BankTransactionFilterParams) => !!filters.search?.trim();
const filtersByTag = (filters: BankTransactionFilterParams) => !!filters.tagIds?.length;

const TAGGED: readonly QueryFilters[] = [
  ...SIGNED,
  {queryKey: tagQueryKeys.all},
  {queryKey: bankQueryKeys.transactionsRoot},
  {queryKey: bankQueryKeys.transactionRoot},
  {
    queryKey: dashboardQueryKeys.root,
    predicate: (query) =>
      query.queryKey[1] === 'list-totals' || query.queryKey[1] === 'day-totals' || tagTotals(query),
  },
];

export const refreshTagged = (queryClient: QueryClient) =>
  Promise.all(TAGGED.map((filters) => queryClient.invalidateQueries(filters)));

export const useUpdateNote = () => {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<
    BankTransaction,
    HttpError,
    BankTransactionNoteUpdate & {id: BankTransaction['id']}
  >({
    meta: {savesChange: true},
    mutationFn: ({id, note}) =>
      writeTransactions(queryClient, {
        kind: 'note',
        ids: [id],
        send: () =>
          api.patch<BankTransaction>(`/bank-transactions/${id}/note`, {
            note,
          } satisfies BankTransactionNoteUpdate),
        stored: (updated) => updated,
        refresh: () =>
          Promise.all([refreshFiltered(queryClient, searches), refreshSigned(queryClient)]),
      }),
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
    meta: {savesChange: true},
    mutationFn: ({id, tagIds}) =>
      writeTransactions(queryClient, {
        kind: 'tags',
        ids: [id],
        send: () =>
          api.put<BankTransaction>(`/bank-transactions/${id}/tags`, {
            tagIds,
          } satisfies BankTransactionTagsUpdate),
        stored: (updated) => updated,
        refresh: () =>
          Promise.all([
            queryClient.invalidateQueries({queryKey: tagQueryKeys.all}),
            queryClient.invalidateQueries({
              queryKey: dashboardQueryKeys.root,
              predicate: tagTotals,
            }),
            refreshFiltered(queryClient, filtersByTag),
            refreshSigned(queryClient),
          ]),
      }),
  });
  return {updateTransactionTags: mutateAsync, isPending};
};

export const tagNameTaken = (error: unknown) => errorCode(error, ['tag_name_taken']);

export const tagIsGone = (error: unknown) => errorCode(error, ['tag_not_found']) !== undefined;

export function tagSaveFailure(error: unknown, otherFailure: string): string | null {
  const refusal = tagNameTaken(error);
  if (refusal) return TAG_ERROR_MESSAGES[refusal];
  return wasToasted(error) ? null : otherFailure;
}

export const useCreateTag = ({
  failsInPlace,
  savesChange,
}: {failsInPlace?: boolean; savesChange?: boolean} = {}) => {
  const writes = useWritesTo<Tag, TagSaveRequest>([{queryKey: tagQueryKeys.all}], {waits: true});
  const {mutateAsync, isPending} = useMutation({
    ...writes,
    meta: {savesChange},
    mutationFn: async (body: TagSaveRequest) => {
      const tag = await api.post<Tag>('/tags', body, {failsInPlace});
      noteNewTag(tag);
      return tag;
    },
  });
  return {createTag: mutateAsync, isPending};
};

const TAG_WRITE = {waits: true, readsAgainOn: tagIsGone};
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
  const writes = useWritesTo<Tag, TagUpdateRequest & {id: Tag['id']}>(TAGGED, TAG_WRITE);
  const {mutateAsync} = useMutation({
    ...writes,
    mutationKey: UPDATE_TAG_KEY,
    meta: {savesChange: true},
    mutationFn: ({id, ...body}: TagUpdateRequest & {id: Tag['id']}) =>
      writeTransactions(queryClient, {
        kind: 'tags',
        ids: 'any',
        send: () =>
          api.patch<Tag>(`/tags/${id}`, body satisfies TagUpdateRequest, {failsInPlace: true}),
      }),
  });
  return {updateTag: mutateAsync};
};

function asUnsent(error: unknown): never {
  throw error instanceof NetworkError ? new NetworkError(error.wispAnswers) : error;
}

export const useMergeTag = () => {
  const queryClient = useQueryClient();
  const [unconfirmed, setUnconfirmed] = useState<TagWithCount>();
  const writes = useWritesTo<TagWithCount, {id: Tag['id']; into: TagWithCount}>(TAGGED, TAG_WRITE);
  const {mutateAsync} = useMutation({
    ...writes,
    mutationKey: MERGE_TAG_KEY,
    meta: {savesChange: true},
    mutationFn: async ({id, into}: {id: Tag['id']; into: TagWithCount}) => {
      if (unconfirmed) {
        const tags = await readTags({failsInPlace: true}).catch(asUnsent);
        if (!tags.some((tag) => tag.id === id)) return unconfirmed;
        setUnconfirmed(undefined);
      }
      try {
        await writeTransactions(queryClient, {
          kind: 'tags',
          ids: 'any',
          send: () =>
            api.post<TagWithCount>(
              `/tags/${id}/merge`,
              {intoTagId: into.id} satisfies TagMergeRequest,
              {failsInPlace: true},
            ),
        });
      } catch (error) {
        if (isUnconfirmed(error)) {
          noteMerge(id, into.id);
          setUnconfirmed(into);
        }
        throw error;
      }
      noteMerge(id, into.id);
      return into;
    },
  });
  return {mergeTag: mutateAsync, unconfirmed};
};

export const useDeleteTag = () => {
  const queryClient = useQueryClient();
  const writes = useWritesTo<void, Tag['id']>(TAGGED, TAG_WRITE);
  const {mutateAsync} = useMutation({
    ...writes,
    mutationKey: DELETE_TAG_KEY,
    meta: {savesChange: true},
    mutationFn: (id: Tag['id']) =>
      writeTransactions(queryClient, {
        kind: 'tags',
        ids: 'any',
        send: () => api.delete<void>(`/tags/${id}`, undefined, {failsInPlace: true}),
      }),
  });
  return {deleteTag: mutateAsync};
};

export function useTransactionsWithBoth(tags: readonly [TagWithCount, TagWithCount] | null) {
  const {dataUpdatedAt: tagsReadAt} = useGetTags();
  const {data, dataUpdatedAt, isPlaceholderData, isError, error, fetchStatus, refetch} = useQuery({
    ...listTotalsQueryOptions({tagIds: tags ? tags.map(({id}) => id) : []}),
    enabled: !!tags,
  });
  const isOlder = data !== undefined && dataUpdatedAt < tagsReadAt;
  const readsAgain = isOlder && fetchStatus === 'idle' && !isError;
  useEffect(() => {
    if (readsAgain) void refetch();
  }, [readsAgain, refetch]);
  const total = isOlder ? undefined : data;
  const failure = useHeldFailure({
    data: total,
    isPlaceholderData,
    isError,
    error,
    fetchStatus,
    refetch,
  });
  const count =
    tags && total
      ? Math.max(0, tags[0].transactionCount + tags[1].transactionCount - total.count)
      : undefined;
  const isLoading = !!tags && count === undefined && !failure;
  return {count, isLoading, isFirstCount: isLoading && data === undefined, failure};
}
