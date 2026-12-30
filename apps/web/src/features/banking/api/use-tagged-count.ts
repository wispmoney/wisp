import {useQuery} from '@tanstack/react-query';
import type {Tag} from '@wisp/contracts';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {listTotalsQueryOptions} from './use-bank-transaction-ledger';

export function useTaggedCount(
  filters: BankTransactionFilterParams | null,
  matching: number,
  tagId: Tag['id'] | undefined,
) {
  const alreadyFiltered = filters?.tagIds ?? [];
  const enabled = filters !== null && tagId !== undefined;
  const countOf = (tagIds: Tag['id'][]) => ({
    ...listTotalsQueryOptions({...filters, tagIds}),
    enabled,
  });
  const withTag = useQuery(countOf(tagId ? [tagId] : [])).data?.count;
  const withAnyOfThem = useQuery(countOf(tagId ? [...new Set([...alreadyFiltered, tagId])] : []))
    .data?.count;
  if (!enabled || withTag === undefined) return undefined;
  if (alreadyFiltered.length === 0) return withTag;
  const withBoth = (all: number) => matching + withTag - all;
  return withAnyOfThem === undefined ? undefined : withBoth(withAnyOfThem);
}
