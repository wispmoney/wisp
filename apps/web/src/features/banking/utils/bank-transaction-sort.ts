import type {BankTransactionSortParams} from '../types/bank-transaction';

type Sort = NonNullable<BankTransactionSortParams>;

export const SORTS = {
  newest: {label: 'Newest first', sort: {by: 'date', order: 'DESC'}},
  oldest: {label: 'Oldest first', sort: {by: 'date', order: 'ASC'}},
  out: {label: 'Largest out first', sort: {by: 'amount', order: 'ASC'}},
  in: {label: 'Largest in first', sort: {by: 'amount', order: 'DESC'}},
} as const satisfies Record<string, {label: string; sort: Sort}>;
type SortId = keyof typeof SORTS;
export const SORT_IDS = Object.keys(SORTS) as SortId[];

export const sortIdOf = (sort: Sort): SortId =>
  SORT_IDS.find((id) => SORTS[id].sort.by === sort.by && SORTS[id].sort.order === sort.order) ??
  'newest';

export const sortLabel = (sort: Sort) => SORTS[sortIdOf(sort)].label;

/** Newest first is the list's own order: any other is a choice the owner made, shown as a chip. */
export const isDefaultSort = (sort: Sort) => sortIdOf(sort) === 'newest';
