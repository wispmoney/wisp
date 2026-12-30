import {useLayoutEffect, useRef} from 'react';

import type {MovingPart} from '@/utils/moving-part';

export function PartPlace({part}: {part: MovingPart}) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => part.standIn(place.current!), [part]);
  return <div ref={place} className='contents' />;
}
