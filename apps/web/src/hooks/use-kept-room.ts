import {type RefObject, useEffectEvent, useLayoutEffect, useState} from 'react';

import {goToPart, isScrolledPast, pageScroller, roomToStay} from '@/utils/page-scroller';

export function useKeptRoom(scope: string) {
  const [room, setRoom] = useState({scope, height: 0});
  const minHeight = (room.scope === scope && room.height) || undefined;
  const keepPlace = (area: HTMLElement | null) => setRoom({scope, height: roomToStay(area)});
  return {
    minHeight,
    keepPlace,
    settle: (area: HTMLElement | null, start: HTMLElement | null) => {
      const scroller = pageScroller();
      if (!minHeight || !area || !scroller) return;
      if (start && !isScrolledPast(start)) return keepPlace(area);
      const {scrollTop} = scroller;
      area.style.minHeight = '';
      if (scroller.scrollHeight - scroller.clientHeight < scrollTop) goToPart(start);
      setRoom({scope, height: 0});
    },
  };
}

export type KeptRoom = ReturnType<typeof useKeptRoom>;

export function useSettledRoom(
  {settle}: KeptRoom,
  area: HTMLElement | null,
  {
    isSettled,
    answer,
    start,
  }: {
    isSettled: boolean;
    answer: string;
    start?: RefObject<HTMLElement | null>;
  },
) {
  const onSettled = useEffectEvent(() => settle(area, start?.current ?? null));
  useLayoutEffect(() => {
    if (isSettled) onSettled();
  }, [isSettled, answer]);
}
