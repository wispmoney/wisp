import {type KeyboardEvent, useRef} from 'react';

import {cn} from '@/utils/cn';
import {ordinal} from '@/utils/ordinal';

const WEEK = 7;

const DAY =
  'press focus-ring min-h-11 min-w-0 wide:pointer-fine:min-h-9 rounded-row text-center font-text text-choice tabular-nums transition-[background-color,color,scale,opacity] duration-press';
const FILLS = {
  chosen:
    'focus-outside bg-action text-on-action forced-colors:border forced-colors:border-forced-edge',
  open: 'focus-inside text-ink aria-disabled:opacity-50 not-aria-disabled:hover:bg-row-hover not-aria-disabled:active:bg-row-selected',
} as const;

type DayGridProps = {
  label: string;
  last: number;
  value: number | null;
  onValueChange: (day: number) => void;
  busy?: boolean;
  arrowsOnlyMove?: boolean;
};

export function DayGrid({
  label,
  last,
  value,
  onValueChange,
  busy = false,
  arrowsOnlyMove = false,
}: DayGridProps) {
  const grid = useRef<HTMLDivElement>(null);
  const days = Array.from({length: last}, (_, index) => index + 1);

  const choose = (day: number) => {
    if (!busy && day !== value) onValueChange(day);
  };
  const move = (event: KeyboardEvent, day: number) => {
    const next = {
      ArrowRight: day + 1,
      ArrowDown: day + WEEK,
      ArrowLeft: day - 1,
      ArrowUp: day - WEEK,
      Home: 1,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (busy || next < 1 || next > last) return;
    grid.current!.querySelector<HTMLElement>(`[data-day="${next}"]`)!.focus();
    if (!arrowsOnlyMove) choose(next);
  };

  return (
    <div
      ref={grid}
      role='radiogroup'
      aria-label={label}
      aria-disabled={busy || undefined}
      className='grid grid-cols-7 gap-0.5 max-wide:-mx-2 max-wide:gap-x-0'
    >
      {days.map((day) => (
        <button
          key={day}
          type='button'
          role='radio'
          data-day={day}
          aria-label={ordinal(day)}
          aria-checked={day === value}
          aria-disabled={busy || undefined}
          tabIndex={day === (value ?? 1) ? 0 : -1}
          onClick={() => choose(day)}
          onKeyDown={(event) => move(event, day)}
          className={cn(DAY, FILLS[day === value ? 'chosen' : 'open'])}
        >
          {day}
        </button>
      ))}
    </div>
  );
}
