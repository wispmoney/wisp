import {type ReactNode, useId, useRef, useState} from 'react';

import {
  type PanelChartNote,
  PanelChartTitle,
} from '@/features/dashboard/components/panel-bar-chart';
import {usePinRelease} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

/** One part of the bar: its name, icon and amount for the title line, its length in cents, and its colour. */
export type BarSegment = {
  key: string;
  label: string;
  icon?: ReactNode;
  amount: string;
  cents: number;
  color: string;
};

/**
 * Recurring's thin bar of amounts under a title line. Pointing at a segment, or tapping it on a touch screen, names it on
 * the title line, which keeps its height, so nothing under the bar moves.
 */
export function RecurringBar({title, segments}: {title: string; segments: BarSegment[]}) {
  const id = useId();
  const bar = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  usePinRelease(pinned !== null, bar, () => setPinned(null));
  const shown = segments.filter(({cents}) => cents > 0);
  const read = shown.find(({key}) => key === (hovered ?? pinned));
  const note: PanelChartNote | null = read
    ? {when: read.label, amount: read.amount, icon: read.icon}
    : null;
  return (
    <section aria-labelledby={id} data-testid='recurring-chart' className='mt-4 grid grid-cols-1'>
      <PanelChartTitle id={id} as='h2' title={title} note={note} />
      <div
        ref={bar}
        {...(shown.length > 0
          ? {
              role: 'img',
              'aria-label': shown.map(({label, amount}) => `${label} ${amount}`).join(', '),
            }
          : {'aria-hidden': true})}
        className='flex h-6 items-center gap-0.5'
        onPointerLeave={() => setHovered(null)}
      >
        {shown.length === 0 && <div className='h-2 flex-1 rounded-full bg-muted' />}
        {shown.map((segment, index) => (
          <div
            key={segment.key}
            data-testid='recurring-bar-segment'
            data-segment={segment.key}
            style={{flexGrow: segment.cents}}
            className='flex h-full min-w-1.5 basis-0 items-center'
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') setHovered(segment.key);
            }}
            onPointerDown={(event) => {
              if (event.pointerType !== 'mouse') setPinned(segment.key);
            }}
          >
            <span
              style={{background: segment.color}}
              className={cn(
                'h-2 w-full transition-[height,opacity] motion-reduce:transition-none',
                index === 0 && 'rounded-l-full',
                index === shown.length - 1 && 'rounded-r-full',
                read === segment && 'h-3',
                read && read !== segment && 'opacity-40',
              )}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
