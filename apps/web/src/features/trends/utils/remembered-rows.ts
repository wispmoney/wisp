import {hasRowCounts, readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'trends';
const FIRST = {
  hasNotes: 1,
  categories: 8,
  merchants: 10,
  tags: 0,
  tagRows: 3,
  sources: 4,
  accounts: 3,
  categoryMerchants: 6,
  moreCategoryMerchants: 1,
};

export const trendsRows = () => readRowCounts(PAGE, FIRST);

export const rememberTrendsRows = (counts: Partial<typeof FIRST>) =>
  rememberRowCounts(PAGE, counts);

export const hasTrendsRows = (sections: (keyof typeof FIRST)[]) => hasRowCounts(PAGE, sections);
