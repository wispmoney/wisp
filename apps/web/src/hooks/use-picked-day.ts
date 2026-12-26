import {useRef, useState} from 'react';

import {useKeepInEntry, useShownEntry} from './use-shown-entry';

type Day = string | undefined;

export function usePickedDay(savedDay: Day) {
  const keep = useKeepInEntry();
  const {__TSR_index: entry} = useShownEntry();
  const [reading, setReading] = useState<{entry: number; day: Day} | null>(null);
  const unsaved = useRef<{day: Day} | null>(null);
  const chart = useRef<HTMLDivElement>(null);
  const isHere = reading?.entry === entry;
  if (reading && !isHere) setReading(null);

  const read = (day: Day) => {
    unsaved.current = {day};
    setReading({entry, day});
  };
  const save = () => {
    if (!unsaved.current) return;
    void keep({search: unsaved.current});
    unsaved.current = null;
  };
  const reset = () => {
    read(undefined);
    save();
    chart.current?.focus({preventScroll: true});
  };
  const day = isHere ? reading.day : savedDay;
  const takeAlong = () => {
    unsaved.current = null;
    return {day};
  };
  return {day, read, save, reset, takeAlong, chart};
}

export type PickedDay = ReturnType<typeof usePickedDay>;
