import {
  ArrowDownUp,
  ArrowLeftRight,
  Banknote,
  Calendar,
  CircleAlert,
  CircleDashed,
  Clock,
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

export const TRANSACTION_FILTERS = {
  date: {label: 'Date', icon: Calendar},
  categories: {label: 'Categories', icon: Shapes},
  merchantGroup: {label: 'Merchant', icon: Store},
  bankAccountIds: {label: 'Bank accounts', icon: Landmark},
  amount: {label: 'Amount', icon: Banknote},
  cashFlows: {label: 'Cash flow', icon: ArrowLeftRight},
  tagIds: {label: 'Tags', icon: Tag},
  categorySources: {label: 'Category source', icon: Sparkles},
} as const satisfies Record<string, {label: string; icon: LucideIcon}>;

export type TransactionFilterId = keyof typeof TRANSACTION_FILTERS;

export const LINK_FILTER_ICONS = {
  uncategorized: CircleAlert,
  waiting: Clock,
  baseAmount: Sigma,
  categoryStatuses: CircleDashed,
  recurringSeriesKey: Repeat,
  incomeSource: HandCoins,
} as const satisfies Record<string, LucideIcon>;

export const SORT_ICON = ArrowDownUp;

export function showTransactionsLabel(total: number | undefined) {
  if (total === undefined) return 'Show transactions';
  return `Show ${total.toLocaleString()} ${total === 1 ? 'transaction' : 'transactions'}`;
}
