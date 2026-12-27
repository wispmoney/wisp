import {useEffect} from 'react';

import {useShownEntry} from '@/hooks/use-shown-entry';

declare module '@tanstack/react-router' {
  interface HistoryState {
    landsOn?: string;
  }
}

export const MAIN_CURRENCY_ROW = 'setting-main-currency';

export function useLandsHere(id: string, isReady: boolean) {
  const {landsOn, __TSR_key: entry} = useShownEntry();
  const lands = isReady && landsOn === id;
  useEffect(() => {
    if (!lands) return;
    const control = document.getElementById(id)?.querySelector('button');
    control?.scrollIntoView({block: 'center'});
    control?.focus({preventScroll: true});
  }, [lands, entry, id]);
}
