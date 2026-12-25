import {useLocation} from '@tanstack/react-router';
import {useRef, useState} from 'react';

import {useKeepInEntry} from './use-keep-in-entry';

type Day = string | undefined;

export function usePickedDay(savedDay: Day) {
  const keep = useKeepInEntry();
  const entry = useLocation({select: ({state}) => state.__TSR_index});
  const [reading, setReading] = useState<{entry: number; day: Day} | null>(null);
  const unsaved = useRef<{day: Day} | null>(null);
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
  const day = isHere ? reading.day : savedDay;
  const takeAlong = () => {
    unsaved.current = null;
    return {day};
  };
  return {day, read, save, takeAlong};
}
