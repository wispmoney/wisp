import {type ReactNode, useId, useState} from 'react';

import {type PanelChartNote, PanelChartTitle} from '@/components/charts/panel-bar-chart';
import {CHART_TOUCH_AREA, useChartTouch, usePinRelease} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

export type BarSegment = {
  key: string;
  label: string;
  icon?: ReactNode;
  amount: string;
  cents: number;
  color: string;
};

export function RecurringBar({title, segments}: {title: string; segments: BarSegment[]}) {
  const id = useId();
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const shown = segments.filter(({cents}) => cents > 0);
  const {ref: bar, handlers} = useChartTouch({show: (area, x) => setPinned(segmentAt(area, x))});
  usePinRelease(pinned !== null, bar, () => setPinned(null));
  const read = shown.find(({key}) => key === (hovered ?? pinned));
  const note: PanelChartNote | null = read
    ? {when: read.label, amount: read.amount, icon: read.icon}
    : null;
  return (
    <section aria-labelledby={id} className='mt-4 grid grid-cols-1'>
      <PanelChartTitle id={id} as='h2' title={title} note={note} />
      <div
        ref={bar}
        {...handlers}
        {...(shown.length > 0
          ? {
              role: 'img',
              'aria-label': shown.map(({label, amount}) => `${label} ${amount}`).join(', '),
            }
          : {'aria-hidden': true})}
        className={cn(
          CHART_TOUCH_AREA,
          'flex h-6 items-center gap-0.5',
          shown.length > 0 && 'cursor-crosshair',
        )}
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

function segmentAt(bar: HTMLElement | null, x: number) {
  const parts = [...bar!.querySelectorAll<HTMLElement>('[data-segment]')];
  const part = parts.filter((one) => one.getBoundingClientRect().left <= x).pop() ?? parts[0];
  return part?.dataset.segment ?? null;
}
