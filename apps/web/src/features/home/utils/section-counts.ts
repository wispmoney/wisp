import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'home';

const FIRST = {
  line: 1,
  needs: 0,
  needsRoom: 0,
  standsOut: 2,
  standsOutRoom: 0,
  due: 4,
  dueRoom: 0,
  latest: 6,
};
export type SectionCounts = typeof FIRST;

export const readSectionCounts = () => readRowCounts(PAGE, FIRST);
export const rememberSectionCounts = (counts: Partial<SectionCounts>) =>
  rememberRowCounts(PAGE, counts);

const LATEST_ROWS = 6;
const MORE_WITHOUT_STAND_OUTS = 2;
const MORE_WITHOUT_DUE = 4;

export const latestRows = ({standsOut, due}: Pick<SectionCounts, 'standsOut' | 'due'>) =>
  LATEST_ROWS + (standsOut > 0 ? 0 : MORE_WITHOUT_STAND_OUTS) + (due > 0 ? 0 : MORE_WITHOUT_DUE);
