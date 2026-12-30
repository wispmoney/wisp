import type {HistoryState} from '@tanstack/react-router';

import {useKeepInEntry, useShownEntry} from './use-shown-entry';

export const ROWS_AT_ONCE = 50;

type GrownList = {shows: string; count: number};

declare module '@tanstack/react-router' {
  interface HistoryState {
    grownLists?: Record<string, GrownList>;
  }
}

export const keptGrownList = ({grownLists}: HistoryState): HistoryState => ({grownLists});

export function useGrownList(place: string, shows = place, first = ROWS_AT_ONCE) {
  const keep = useKeepInEntry();
  const {grownLists} = useShownEntry();
  const grown = grownLists?.[place];
  const count = grown?.shows === shows ? grown.count : first;
  const showMore = () =>
    void keep({
      usesPage: true,
      state: {grownLists: {...grownLists, [place]: {shows, count: count + ROWS_AT_ONCE}}},
    });
  return {count, showMore};
}

export type GrownRows = ReturnType<typeof useGrownList>;
