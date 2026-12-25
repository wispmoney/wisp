import {useNavigate} from '@tanstack/react-router';
import {useEffect, useState} from 'react';

let shown: {day: string | undefined} | undefined;

export const withPickedDay = <Search extends object>(search: Search): Search =>
  shown ? {...search, ...shown} : search;

export function usePickedDay(openDay: string | undefined) {
  const navigate = useNavigate();
  const [day, setDay] = useState(openDay);
  useEffect(() => {
    const own = {day};
    shown = own;
    return () => {
      if (shown === own) shown = undefined;
    };
  }, [day]);
  const isStale = openDay !== undefined && openDay !== day;
  useEffect(() => {
    if (!isStale) return;
    void navigate({
      to: '.',
      search: (previous) => ({...previous, day: undefined}),
      state: (previous) => ({...previous, opener: undefined}),
      replace: true,
      resetScroll: false,
    });
  }, [isStale, navigate]);
  const pick = (next: string | undefined) => {
    shown = {day: next};
    setDay(next);
  };
  return [day, pick] as const;
}
