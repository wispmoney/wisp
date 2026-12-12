import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'home';

/** What a first visit draws while it loads. The heights are in px, since those rows wrap; `line` is 0 or 1. */
const FIRST = {
  line: 1,
  needs: 0,
  needsHeight: 0,
  standsOut: 2,
  standsOutHeight: 0,
  due: 4,
  latest: 6,
};
export type SectionCounts = typeof FIRST;

export const readSectionCounts = () => readRowCounts(PAGE, FIRST);
export const rememberSectionCounts = (counts: Partial<SectionCounts>) =>
  rememberRowCounts(PAGE, counts);

const LATEST_ROWS = 6;
const MORE_WITHOUT_STAND_OUTS = 2;
const MORE_WITHOUT_DUE = 4;

/** Grows when another section is missing, so the page is about as long for everyone. */
export const latestRows = ({standsOut, due}: Pick<SectionCounts, 'standsOut' | 'due'>) =>
  LATEST_ROWS + (standsOut > 0 ? 0 : MORE_WITHOUT_STAND_OUTS) + (due > 0 ? 0 : MORE_WITHOUT_DUE);
