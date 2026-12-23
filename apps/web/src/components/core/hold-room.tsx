import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

type HoldRoomProps = {
  room: ReactNode[];
  align?: 'fill' | 'end';
  children: ReactNode;
};

const ALIGN = {fill: 'grid-cols-1', end: 'ml-auto justify-items-end'} as const;

export function HoldRoom({room, align = 'fill', children}: HoldRoomProps) {
  return (
    <div className={cn('grid *:col-start-1 *:row-start-1', ALIGN[align])}>
      <div>{children}</div>
      {room.map((content, i) => (
        <div key={i} aria-hidden className='invisible'>
          {content}
        </div>
      ))}
    </div>
  );
}
