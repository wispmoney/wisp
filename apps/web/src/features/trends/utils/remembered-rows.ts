import {hasRowCounts, readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'trends';
const FIRST = {
  hasNotes: 1,
  categories: 8,
  categoriesHeight: 0,
  merchants: 10,
  merchantsHeight: 0,
  tags: 0,
  tagRows: 3,
  tagRowsHeight: 0,
  oneOffs: 3,
  oneOffsHeight: 0,
  changes: 0,
  changesHeight: 0,
  moneyFlow: 320,
};

export const trendsRows = () => readRowCounts(PAGE, FIRST);

export const rememberTrendsRows = (counts: Partial<typeof FIRST>) =>
  rememberRowCounts(PAGE, counts);

export const hasTrendsRows = (sections: (keyof typeof FIRST)[]) => hasRowCounts(PAGE, sections);

export const breakdownRooms = {
  category: {count: 'categories', height: 'categoriesHeight'},
  merchant: {count: 'merchants', height: 'merchantsHeight'},
  tag: {count: 'tagRows', height: 'tagRowsHeight'},
} as const;
