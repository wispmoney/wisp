import {hasRowCounts, readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

import type {HomeSectionKey} from './section-layout';

const PAGE = 'home';

const FIRST = {
  line: 1,
  hasNotes: 1,
  needs: 0,
  needsRoom: 0,
  standsOut: 2,
  standsOutRoom: 0,
  due: 4,
  dueRoom: 0,
  latest: 6,
  latestRoom: 0,
};
export type SectionCounts = typeof FIRST;

export const readSectionCounts = () => readRowCounts(PAGE, FIRST);
export const rememberSectionCounts = (counts: Partial<SectionCounts>) =>
  rememberRowCounts(PAGE, counts);

export const roomOf = (list: HTMLElement | null) =>
  Math.round((list?.getBoundingClientRect().height ?? 0) * 10) / 10;

const COUNT_OF = {
  needs: 'needs',
  standsOut: 'standsOut',
  coming: 'due',
  latest: 'latest',
} as const satisfies Record<HomeSectionKey, keyof SectionCounts>;

export const hasSectionCounts = (sections: HomeSectionKey[]) =>
  hasRowCounts(
    PAGE,
    sections.map((section) => COUNT_OF[section]),
  );

const LATEST_ROWS = 6;
const MORE_WITHOUT_STAND_OUTS = 2;
const MORE_WITHOUT_DUE = 4;

export const latestRows = ({standsOut, due}: Pick<SectionCounts, 'standsOut' | 'due'>) =>
  LATEST_ROWS + (standsOut > 0 ? 0 : MORE_WITHOUT_STAND_OUTS) + (due > 0 ? 0 : MORE_WITHOUT_DUE);
