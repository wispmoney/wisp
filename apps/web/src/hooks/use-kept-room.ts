import {useState} from 'react';

import {roomToStay} from '@/utils/page-scroller';

export function useKeptRoom(scope: string) {
  const [room, setRoom] = useState({scope, height: 0, isWhole: false});
  const isHere = room.scope === scope;
  return {
    minHeight: (isHere && room.height) || undefined,
    keepWhole: (area: HTMLElement | null) =>
      setRoom({scope, height: area?.getBoundingClientRect().height ?? 0, isWhole: true}),
    keepPlace: (area: HTMLElement | null) => {
      if (isHere && room.isWhole) setRoom({scope, height: roomToStay(area), isWhole: false});
    },
  };
}

export type KeptRoom = ReturnType<typeof useKeptRoom>;
