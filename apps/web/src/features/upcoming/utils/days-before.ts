import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'upcoming';

export const daysBeforeToday = () => readRowCounts(PAGE, {daysBefore: 0}).daysBefore;
export const rememberDaysBefore = (daysBefore: number) => rememberRowCounts(PAGE, {daysBefore});
