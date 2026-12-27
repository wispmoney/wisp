import type {HistoryState} from '@tanstack/react-router';

import {useKeepInEntry, useShownEntry} from './use-shown-entry';

export const ROWS_AT_ONCE = 50;

type GrownList = {list: string; count: number};

declare module '@tanstack/react-router' {
  interface HistoryState {
    grownList?: GrownList;
    grownLists?: Record<string, number>;
  }
}

export const keptGrownList = ({grownList}: HistoryState): HistoryState => ({grownList});

export function useGrownList(list: string) {
  const keep = useKeepInEntry();
  const {grownList} = useShownEntry();
  const count = grownList?.list === list ? grownList.count : ROWS_AT_ONCE;
  const showMore = () => void keep({state: {grownList: {list, count: count + ROWS_AT_ONCE}}});
  return {count, showMore};
}

export function useOwnGrownList(list: string) {
  const keep = useKeepInEntry();
  const {grownLists} = useShownEntry();
  const count = grownLists?.[list] ?? ROWS_AT_ONCE;
  const showMore = () =>
    void keep({state: {grownLists: {...grownLists, [list]: count + ROWS_AT_ONCE}}});
  return {count, showMore};
}

export type GrownRows = ReturnType<typeof useGrownList>;
