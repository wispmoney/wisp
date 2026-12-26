import {hasRowCounts, readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

import type {HomeSectionKey} from './section-names';

const PAGE = 'home';

const FIRST = {
  line: 1,
  hasNotes: 1,
  balanceRoom: 0,
  accounts: 1,
  accountsRoom: 0,
  categories: 6,
  categoriesRoom: 0,
  chosenCategories: -1,
  chosenCategoriesRoom: 0,
  needs: 0,
  needsRoom: 0,
  standsOut: 3,
  standsOutRoom: 0,
  due: 3,
  dueMore: 0,
  dueRoom: 0,
  latest: 6,
  latestRoom: 0,
};
export type SectionCounts = typeof FIRST;

export const readSectionCounts = () => readRowCounts(PAGE, FIRST);
export const rememberSectionCounts = (counts: Partial<SectionCounts>) =>
  rememberRowCounts(PAGE, counts);

export const roomOf = (element: HTMLElement) =>
  Math.round(element.getBoundingClientRect().height * 1000) / 1000;

const COUNT_OF = {
  categories: 'categories',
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

export const STANDS_OUT_ROWS = 3;
export const latestRows = (wide: boolean) => (wide ? 6 : 4);

const CATEGORY_ROWS = 5;

export const categoryRowCount = (categories: number) => ({
  shown: categories === CATEGORY_ROWS + 1 ? categories : Math.min(categories, CATEGORY_ROWS),
  all: Math.min(categories, CATEGORY_ROWS + 1),
});
