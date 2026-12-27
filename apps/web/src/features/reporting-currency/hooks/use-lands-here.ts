import {useEffect, useRef} from 'react';

import {useShownEntry} from '@/hooks/use-shown-entry';

declare module '@tanstack/react-router' {
  interface HistoryState {
    landsOn?: string;
  }
}

export const MAIN_CURRENCY_ROW = 'main-currency';

export function useLandsHere(name: string, isReady: boolean) {
  const row = useRef<HTMLDivElement>(null);
  const {landsOn, __TSR_key: entry} = useShownEntry();
  const lands = isReady && landsOn === name;
  useEffect(() => {
    if (!lands) return;
    const control = row.current?.querySelector('button');
    control?.scrollIntoView({block: 'center'});
    control?.focus({preventScroll: true});
  }, [lands, entry]);
  return row;
}
