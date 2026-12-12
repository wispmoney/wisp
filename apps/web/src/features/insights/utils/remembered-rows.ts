import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'insights';
/** Rows drawn on a device that has not shown any yet. */
const FIRST = {categories: 8, merchants: 10, tags: 0, tagRows: 3};

/** What this device last showed: categories, every merchant of the period, the owner's tags and those with spending. */
export const insightsRows = () => readRowCounts(PAGE, FIRST);

export const rememberInsightsRows = (counts: Partial<typeof FIRST>) =>
  rememberRowCounts(PAGE, counts);
