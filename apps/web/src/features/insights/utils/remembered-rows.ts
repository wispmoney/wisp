import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'insights';
/** Rows, and the money flow's height in px, drawn on a device that has not shown any yet. */
const FIRST = {categories: 8, merchants: 10, tags: 0, tagRows: 3, moneyFlow: 320};

/** What this device last showed: categories, every merchant of the period, the owner's tags and those with spending, and the height of the money flow. */
export const insightsRows = () => readRowCounts(PAGE, FIRST);

export const rememberInsightsRows = (counts: Partial<typeof FIRST>) =>
  rememberRowCounts(PAGE, counts);
