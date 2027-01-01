import {CloudOff, FlaskConical, RefreshCwOff} from 'lucide-react';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

const LOOKS = {
  offline: {Icon: CloudOff, state: 'Offline'},
  stale: {Icon: RefreshCwOff, state: "Couldn't update"},
  demo: {Icon: FlaskConical, state: 'Demo'},
} as const;

const PLACES = {
  bar: {
    text: 'text-message-bar',
    icon: 'mr-soft-gap size-[1.28em]',
    parts: '-mr-state-dot justify-end',
  },
  strip: {
    text: 'gap-soft-gap text-message-strip',
    icon: 'size-[1.1em]',
    parts: '-ml-state-dot',
  },
} as const;

type StateLineProps = {
  look: keyof typeof LOOKS;
  place: keyof typeof PLACES;
  parts: string[];
  action?: ReactNode;
};

const DOT = 'w-state-dot shrink-0 text-center whitespace-pre';

export function StateLine({look, place, parts, action}: StateLineProps) {
  const {Icon, state} = LOOKS[look];
  const classes = PLACES[place];
  const isBar = place === 'bar';
  const said = [state, ...parts, ...(action ? [action] : [])];
  const icon = (
    <span className='flex h-[1lh] shrink-0 items-center'>
      <Icon aria-hidden className={cn('icon-stroke', classes.icon)} />
    </span>
  );
  return (
    <span className='@container block w-full'>
      <span
        data-state-line=''
        className={cn('flex font-text text-ink-quiet tabular-nums', classes.text)}
      >
        {!isBar && icon}
        <span className='block min-w-0 flex-1 overflow-x-clip'>
          <span className={cn('flex flex-wrap', classes.parts)}>
            {said.map((part, index) => (
              <span key={index} className='flex max-w-full'>
                {!isBar && <span className={DOT}>{index > 0 && ' · '}</span>}
                {isBar && index === 0 && icon}
                <span>{part}</span>
                {isBar && <span className={DOT}>{index < said.length - 1 && ' · '}</span>}
              </span>
            ))}
          </span>
        </span>
      </span>
    </span>
  );
}
