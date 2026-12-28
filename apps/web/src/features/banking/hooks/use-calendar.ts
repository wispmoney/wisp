import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

import type {Calendar} from '../utils/shown-period';

export const useCalendar = (): Calendar => ({today: useLocalDate(), startDay: useMonthStartDay()});
