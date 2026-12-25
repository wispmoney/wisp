import {CloudOff, RefreshCwOff} from 'lucide-react';

import {cn} from '@/utils/cn';

const LOOKS = {
  offline: {Icon: CloudOff, state: 'Offline'},
  stale: {Icon: RefreshCwOff, state: "Couldn't update"},
} as const;

type StateLineProps = {
  look: keyof typeof LOOKS;
  place: 'bar' | 'strip';
  parts: string[];
};

const DOT = 'w-state-dot shrink-0 text-center whitespace-pre';

export function StateLine({look, place, parts}: StateLineProps) {
  const {Icon, state} = LOOKS[look];
  const isBar = place === 'bar';
  const said = [state, ...parts];
  const icon = (
    <span className='flex h-[1lh] shrink-0 items-center'>
      <Icon
        aria-hidden
        className={cn('icon-stroke', isBar ? 'mr-soft-gap size-[1.28em]' : 'size-[1.1em]')}
      />
    </span>
  );
  return (
    <span className='@container block w-full'>
      <span
        data-state-line=''
        className={cn(
          'flex font-text text-ink-quiet tabular-nums',
          isBar ? 'text-message-bar' : 'gap-soft-gap text-message-strip',
        )}
      >
        {!isBar && icon}
        <span className='block min-w-0 flex-1 overflow-x-clip'>
          <span
            className={cn('flex flex-wrap', isBar ? '-mr-state-dot justify-end' : '-ml-state-dot')}
          >
            {said.map((part, index) => (
              <span key={part} className='flex max-w-full'>
                {!isBar && <span className={DOT}>{index > 0 && ' · '}</span>}
                {isBar && index === 0 && icon}
                <span>{part}</span>
                {isBar && <span className={DOT}>{index < parts.length && ' · '}</span>}
              </span>
            ))}
          </span>
        </span>
      </span>
    </span>
  );
}
