import {useEffect} from 'react';

import {useShownEntry} from '@/hooks/use-shown-entry';

declare module '@tanstack/react-router' {
  interface HistoryState {
    landsOn?: string;
  }
}

export const MAIN_CURRENCY_ROW = 'main-currency';

export function useLandsHere(setting: string, isReady: boolean) {
  const {landsOn, __TSR_key: entry} = useShownEntry();
  const lands = isReady && landsOn === setting;
  useEffect(() => {
    if (!lands) return;
    const row = document.querySelector<HTMLElement>(`[data-setting="${setting}"]`);
    row?.scrollIntoView({block: 'center'});
    row?.focus({preventScroll: true});
  }, [lands, entry, setting]);
}
