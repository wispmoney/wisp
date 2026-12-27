import {shortDate} from '@/features/transactions/utils/lines';

export const HOME_SECTIONS = {
  categories: 'By category',
  needs: 'Needs you',
  standsOut: 'Stands out this month',
  coming: 'Coming up',
  latest: 'Latest transactions',
} as const;

export type HomeSectionKey = keyof typeof HOME_SECTIONS;

export const inOtherYear = (date: string | null, today: string) =>
  date?.slice(0, 4) !== today.slice(0, 4);

export const NOTHING_THAT_DAY = 'Nothing that day';

export function latestHeading(to: string | undefined, today: string) {
  const titleOf = (day: string) => `Up to ${shortDate(day, inOtherYear(day, today))}`;
  const picked = {title: titleOf(to ?? today), note: NOTHING_THAT_DAY};
  return {title: to && titleOf(to), headingRoom: [{}, picked]};
}
