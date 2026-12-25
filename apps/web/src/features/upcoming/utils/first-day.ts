import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'upcoming';

const numberOf = (date: string) => Number(date.replace(/-/g, ''));
const dateOf = (number: number) => String(number).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');

export function rememberedFirstDay(today: string) {
  const {firstDay, seenOn} = readRowCounts(PAGE, {firstDay: 0, seenOn: 0});
  const isLikelyStill = firstDay < seenOn || seenOn === numberOf(today);
  return firstDay > 0 && isLikelyStill && firstDay <= numberOf(today)
    ? dateOf(firstDay)
    : undefined;
}

export const rememberFirstDay = (firstDay: string, today: string) =>
  rememberRowCounts(PAGE, {firstDay: numberOf(firstDay), seenOn: numberOf(today)});
