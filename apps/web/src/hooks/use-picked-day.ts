import {useRef, useState} from 'react';

import {type Kept, useKeepInEntry, useShownEntry} from './use-shown-entry';

type Day = string | undefined;

const dayAlone = (day: Day): Kept => ({search: {day}});

export function usePickedDay(savedDay: Day, keptWith = dayAlone) {
  const keep = useKeepInEntry();
  const {__TSR_index: entry} = useShownEntry();
  const [reading, setReading] = useState<{entry: number; day: Day} | null>(null);
  const unsaved = useRef<{day: Day} | null>(null);
  const chart = useRef<HTMLDivElement>(null);
  const isHere = reading !== null && reading.entry === entry;
  if (reading && !isHere) setReading(null);

  const read = (day: Day) => {
    unsaved.current = {day};
    setReading({entry, day});
  };
  const save = () => {
    if (!unsaved.current) return;
    void keep(keptWith(unsaved.current.day));
    unsaved.current = null;
  };
  const reset = () => {
    read(undefined);
    save();
    chart.current?.focus({preventScroll: true});
  };
  const day = isHere ? reading.day : savedDay;
  const takeAlong = (along: Day) => {
    unsaved.current = null;
    return keptWith(along);
  };
  return {day, read, save, reset, takeAlong, chart};
}

export type PickedDay = ReturnType<typeof usePickedDay>;

export function useDayOnScreen(): PickedDay {
  const [day, setDay] = useState<Day>();
  const chart = useRef<HTMLDivElement>(null);
  const reset = () => {
    setDay(undefined);
    chart.current?.focus({preventScroll: true});
  };
  return {day, read: setDay, save: () => undefined, reset, takeAlong: () => ({}), chart};
}
