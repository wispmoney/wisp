import {useState} from 'react';

import {roomToStay} from '@/utils/page-scroller';

export function useKeptRoom(scope: string) {
  const [room, setRoom] = useState({scope, height: 0});
  return {
    minHeight: (room.scope === scope && room.height) || undefined,
    keepPlace: (area: HTMLElement | null) => setRoom({scope, height: roomToStay(area)}),
  };
}

export type KeptRoom = ReturnType<typeof useKeptRoom>;
