import {hasRowCounts, readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';
import {textSizeNow} from '@/utils/text-size';

import type {HomeSectionKey} from './section-names';

const PAGE = 'home';
const MOST_LATEST_ROWS = 14;

const FIRST = {
  line: 1,
  windowWidth: 0,
  textSize: 0,
  hasNotes: 1,
  notesRoom: 0,
  chosenNotesRoom: 0,
  deltaRoom: 0,
  chosenDeltaRoom: 0,
  balanceRoom: 0,
  balanceDay: 1,
  accounts: 1,
  accountsRoom: 0,
  categories: 6,
  categoriesRoom: 0,
  chosenCategories: -1,
  chosenCategoriesRoom: 0,
  chosenLatest: -1,
  chosenLatestRoom: 0,
  needs: 0,
  needsRoom: 0,
  standsOut: 3,
  standsOutRoom: 0,
  standsOutSectionRoom: 0,
  due: 3,
  dueMore: 0,
  dueRoom: 0,
  latest: MOST_LATEST_ROWS,
  latestRoom: 0,
};
export type SectionCounts = typeof FIRST;

export const USUAL_COUNTS: SectionCounts = {...FIRST, accounts: 2};

export type RoomKey = Extract<keyof SectionCounts, `${string}Room`>;

const NO_ROOMS = Object.fromEntries(
  Object.keys(FIRST)
    .filter((key) => key.endsWith('Room'))
    .map((key) => [key, 0]),
) as Record<RoomKey, number>;

const layoutNow = () => ({
  windowWidth: window.innerWidth,
  textSize: textSizeNow(),
});

const isLaidOutAs = (saved: SectionCounts, {windowWidth, textSize}: ReturnType<typeof layoutNow>) =>
  saved.windowWidth === windowWidth && saved.textSize === textSize;

export function readSectionCounts(): SectionCounts {
  const saved = readRowCounts(PAGE, FIRST);
  return isLaidOutAs(saved, layoutNow()) ? saved : {...saved, ...NO_ROOMS};
}

export const rememberSectionCounts = (counts: Partial<Omit<SectionCounts, RoomKey>>) =>
  rememberRowCounts(PAGE, counts);

export function rememberRoom(room: RoomKey, element: HTMLElement) {
  const layout = layoutNow();
  const isSameLayout = isLaidOutAs(readRowCounts(PAGE, FIRST), layout);
  rememberRowCounts(PAGE, {
    ...(isSameLayout ? undefined : {...NO_ROOMS, ...layout}),
    [room]: roomOf(element),
  });
}

export const roomOf = (element: HTMLElement) =>
  Math.ceil(element.getBoundingClientRect().height * 1000) / 1000;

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

const CHOSEN_COUNT_OF: Partial<Record<HomeSectionKey, keyof SectionCounts>> = {
  categories: 'chosenCategories',
  latest: 'chosenLatest',
};

export const hasChosenCounts = (sections: HomeSectionKey[]) =>
  hasRowCounts(
    PAGE,
    sections.map((section) => CHOSEN_COUNT_OF[section] ?? COUNT_OF[section]),
  );

export const hasAccountCount = () => hasRowCounts(PAGE, ['accounts']);

export const STANDS_OUT_ROWS = 3;
export const latestRows = (wide: boolean) => (wide ? MOST_LATEST_ROWS : 4);

const ACCOUNT_ROWS = 5;

export const accountRowCount = (accounts: number) => ({
  shown: accounts > ACCOUNT_ROWS ? ACCOUNT_ROWS - 1 : accounts,
  all: Math.min(accounts, ACCOUNT_ROWS),
});

const CATEGORY_ROWS = 5;

export const categoryRowCount = (categories: number) => ({
  shown: categories === CATEGORY_ROWS + 1 ? categories : Math.min(categories, CATEGORY_ROWS),
  all: Math.min(categories, CATEGORY_ROWS + 1),
});
