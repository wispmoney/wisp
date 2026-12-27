import type {HistoryState} from '@tanstack/react-router';

import {useKeepInEntry, useShownEntry} from './use-shown-entry';

export const ROWS_AT_ONCE = 50;

type GrownList = {list: string; count: number};

declare module '@tanstack/react-router' {
  interface HistoryState {
    grownList?: GrownList;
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

export type GrownRows = ReturnType<typeof useGrownList>;
