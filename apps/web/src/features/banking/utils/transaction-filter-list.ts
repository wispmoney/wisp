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

/** The filters the menu offers, in its order; `status` stands for To check and Waiting. */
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

export const SORT_ICON = ArrowDownUp;

export function showTransactionsLabel(total: number | undefined) {
  if (total === undefined) return 'Show transactions';
  return `Show ${total.toLocaleString()} ${total === 1 ? 'transaction' : 'transactions'}`;
}
