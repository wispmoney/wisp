import {useRef} from 'react';

import {useMeasured} from '@/components/core/use-measured';

import {type RoomKey, rememberRoom} from '../utils/section-counts';

export function useRememberedRoom<Part extends HTMLElement>(room: RoomKey, isRemembered: boolean) {
  const part = useRef<Part>(null);
  useMeasured(
    part,
    isRemembered ? room : null,
    () => [],
    (element) => rememberRoom(room, element),
  );
  return part;
}
