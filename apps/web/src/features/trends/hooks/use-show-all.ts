import {type HistoryState, useLocation} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import {useKeepInEntry} from '@/hooks/use-keep-in-entry';

export const TOP_ROWS = 10;

declare module '@tanstack/react-router' {
  interface HistoryState {
    fullList?: string;
  }
}

export const keptFullList = ({fullList}: HistoryState): HistoryState => ({fullList});

export function useShowAll(shown: string) {
  const keep = useKeepInEntry();
  const all = useLocation({select: ({state}) => state.fullList === shown});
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
