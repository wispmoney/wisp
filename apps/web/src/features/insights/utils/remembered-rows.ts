import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'insights';
/** Rows drawn on a device that has not shown any yet. */
const FIRST = {
  categories: 8,
  merchants: 10,
  tags: 0,
  tagRows: 3,
  oneOffs: 3,
  oneOffsHeight: 0,
  changes: 0,
  changesHeight: 0,
};

/** The lists under the split; their heights are in px, since their rows wrap. */
export type RowsShown = 'oneOffs' | 'changes';

/** What this device last showed: categories, every merchant of the period, the owner's tags and those with spending. */
export const insightsRows = () => readRowCounts(PAGE, FIRST);

export const rememberInsightsRows = (counts: Partial<typeof FIRST>) =>
  rememberRowCounts(PAGE, counts);
