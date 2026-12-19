import {
  ArrowDownUp,
  ArrowLeftRight,
  Banknote,
  CalendarDays,
  Landmark,
  type LucideIcon,
  Shapes,
  Sparkles,
  Store,
  Tag,
} from 'lucide-react';

export const FACETS = {
  date: {title: 'Dates', icon: CalendarDays, empty: 'All time'},
  merchantGroup: {title: 'Merchant', icon: Store, empty: 'Any'},
  categories: {title: 'Category', icon: Shapes, empty: 'Any'},
  amount: {title: 'Amount', icon: Banknote, empty: 'Any'},
  bankAccountIds: {title: 'Account', icon: Landmark, empty: 'All'},
  cashFlows: {title: 'Type', icon: ArrowLeftRight, empty: 'All'},
  tagIds: {title: 'Tags', icon: Tag, empty: 'Any'},
  categorySources: {title: 'Category source', icon: Sparkles, empty: 'Any'},
  sort: {title: 'Sort by', icon: ArrowDownUp, empty: ''},
} as const satisfies Record<string, {title: string; icon: LucideIcon; empty: string}>;

export type Facet = keyof typeof FACETS;
