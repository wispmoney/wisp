import type {HistoryState} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import {useKeepInEntry, useShownEntry} from '@/hooks/use-shown-entry';

export const TOP_ROWS = 10;

declare module '@tanstack/react-router' {
  interface HistoryState {
    fullList?: string;
  }
}

export const keptFullList = ({fullList}: HistoryState): HistoryState => ({fullList});

export function useShowAll(shown: string) {
  const keep = useKeepInEntry();
  const all = useShownEntry().fullList === shown;
  const list = useRef<HTMLUListElement>(null);
  const focusAdded = useRef(false);
  useEffect(() => {
    if (!all || !focusAdded.current) return;
    focusAdded.current = false;
    list.current?.querySelector<HTMLElement>(`li:nth-child(${TOP_ROWS + 1}) a`)?.focus();
  }, [all]);
  const showAll = (fromKeyboard: boolean) => {
    focusAdded.current = fromKeyboard;
    void keep({state: {fullList: shown}});
  };
  return {all, showAll, list};
}

export type ShowsAll = ReturnType<typeof useShowAll>;
