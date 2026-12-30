import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

type Words = string | readonly string[];

type HoldRoomProps =
  | {as?: 'block'; room: ReactNode[]; align?: 'fill' | 'end'; children: ReactNode}
  | {as: 'text'; room: Words[]; align?: undefined; children: ReactNode};

const WHOLE_PART = 'inline-block max-w-full wrap-break-word';
const ALIGN = {fill: 'grid-cols-1', end: 'ml-auto justify-items-end'} as const;

export function HoldRoom({children, ...props}: HoldRoomProps) {
  if (props.as === 'text')
    return (
      <span className='grid *:col-start-1 *:row-start-1'>
        <span className='min-w-0'>{children}</span>
        {props.room.map((words, i) => (
          <span key={i} aria-hidden className='invisible'>
            {[words].flat().map((part, at) => (
              <span
                key={at}
                data-words={part}
                className={cn('after:content-[attr(data-words)]', at > 0 && WHOLE_PART)}
              />
            ))}
          </span>
        ))}
      </span>
    );
  const {room, align = 'fill'} = props;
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
