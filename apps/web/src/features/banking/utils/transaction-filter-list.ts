import {
  ArrowDownUp,
  ArrowLeftRight,
  Banknote,
  Calendar,
  CircleDashed,
  CircleDot,
  HandCoins,
  Landmark,
  type LucideIcon,
  Repeat,
  Shapes,
  Sigma,
  Sparkles,
  Store,
  Tag,
} from 'lucide-react';

/** The filters the menu offers, in its order. */
export const TRANSACTION_FILTERS = {
  date: {label: 'Date', icon: Calendar},
  amount: {label: 'Amount', icon: Banknote},
  categories: {label: 'Categories', icon: Shapes},
  merchantGroup: {label: 'Merchant', icon: Store},
  tagIds: {label: 'Tags', icon: Tag},
  cashFlows: {label: 'Cash flow', icon: ArrowLeftRight},
  bankAccountIds: {label: 'Bank accounts', icon: Landmark},
  status: {label: 'Status', icon: CircleDot},
  categorySources: {label: 'Category source', icon: Sparkles},
} as const satisfies Record<string, {label: string; icon: LucideIcon}>;

export type TransactionFilterId = keyof typeof TRANSACTION_FILTERS;

/** The filters only a link sets (a total's rows, one recurring payment): the menu has no panel for them. */
export const LINK_FILTER_ICONS = {
  baseAmount: Sigma,
  categoryStatuses: CircleDashed,
  recurringSeriesKey: Repeat,
  incomeSource: HandCoins,
} as const satisfies Record<string, LucideIcon>;

export const STATUS_FILTER_OPTIONS = [
  {key: 'needsAttention', label: 'To check'},
  {key: 'waiting', label: 'Waiting'},
] as const;

export type StatusFilterKey = (typeof STATUS_FILTER_OPTIONS)[number]['key'];
type OwnFilterKey = Exclude<TransactionFilterId, 'status'>;

const STATUS_FILTER_KEYS = STATUS_FILTER_OPTIONS.map(({key}) => key);

/** The search keys a menu filter sets: its own, except Status, which stands for its options' keys. */
export const filterKeysOf = (
  id: TransactionFilterId,
): readonly (StatusFilterKey | OwnFilterKey)[] => (id === 'status' ? STATUS_FILTER_KEYS : [id]);

/** The menu filter that sets a search key; a key only a link sets has none. */
export const filterIdOf = (key: string): TransactionFilterId | undefined => {
  if (STATUS_FILTER_KEYS.some((statusKey) => statusKey === key)) return 'status';
  return key !== 'status' && key in TRANSACTION_FILTERS ? (key as TransactionFilterId) : undefined;
};

export const SORT_ICON = ArrowDownUp;

export function showTransactionsLabel(total: number | undefined) {
  if (total === undefined) return 'Show transactions';
  return `Show ${total.toLocaleString()} ${total === 1 ? 'transaction' : 'transactions'}`;
}
