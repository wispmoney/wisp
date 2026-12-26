import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

type HoldRoomProps =
  | {as?: 'block'; room: ReactNode[]; align?: 'fill' | 'end'; children: ReactNode}
  | {as: 'text'; room: string[]; align?: undefined; children: ReactNode};

const ALIGN = {fill: 'grid-cols-1', end: 'ml-auto justify-items-end'} as const;

export function HoldRoom({as = 'block', room, align = 'fill', children}: HoldRoomProps) {
  if (as === 'text')
    return (
      <span className='grid *:col-start-1 *:row-start-1'>
        <span>{children}</span>
        {room.map((words, i) => (
          <span
            key={i}
            aria-hidden
            data-words={words}
            className='invisible after:content-[attr(data-words)]'
          />
        ))}
      </span>
    );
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
