import {type ReactNode, useRef, useState} from 'react';

import {useMeasured, widthOf} from '@/components/core/use-measured';

import {roomOf} from '../utils/section-counts';

export function KeptRoom({isKept, children}: {isKept: boolean; children: ReactNode}) {
  const room = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState({width: 0, height: 0});
  useMeasured(
    room,
    `${isKept} ${kept.width}`,
    () => [],
    (element) => {
      const width = widthOf(element);
      const height = roomOf(element);
      if (width !== kept.width) setKept({width, height: 0});
      else if (isKept && height > kept.height) setKept({width, height});
    },
  );
  return (
    <div
      ref={room}
      style={kept.height ? {minHeight: kept.height} : undefined}
      className='empty:hidden'
    >
      {children}
    </div>
  );
}
