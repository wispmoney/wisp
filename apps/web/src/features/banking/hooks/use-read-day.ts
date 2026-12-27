import {useState} from 'react';

import type {PickedDay} from '@/hooks/use-picked-day';

import {type ReadingDay, indexOfDay} from '../utils/reading-days';

export function useReadDay(
  days: ReadingDay[],
  counted: ReadingDay | null,
  pickedDay: PickedDay,
  {picksRest = false}: {picksRest?: boolean} = {},
) {
  const [pointed, setPointed] = useState<number | null>(null);
  const found = indexOfDay(days, pickedDay.day);
  const isPicked = found >= 0;
  const rest = counted ? days.indexOf(counted) : days.length - 1;
  const at = isPicked ? found : rest;
  const dayToPick = (date: string) => (!picksRest && date === days[rest]?.date ? undefined : date);
  const day: ReadingDay | undefined = days[pointed ?? at];
  const isRead =
    pointed === null ? isPicked : day !== undefined && dayToPick(day.date) !== undefined;
  return {days, day, at, pointed, setPointed, isPicked, isRead, dayToPick};
}

export type ReadDay = ReturnType<typeof useReadDay>;
