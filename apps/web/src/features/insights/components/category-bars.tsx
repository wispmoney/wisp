import {Bone, TextBone} from '@/features/dashboard/components/loading';
import {axisFormatter, axisTicks} from '@/features/dashboard/utils/chart-axis';
import {wholeCents} from '@/features/dashboard/utils/format';
import {useWidth} from '@/hooks/use-width';
import {cn} from '@/utils/cn';

import type {CategoryBar} from '../utils/category-figures';

const PLOT = 'h-40';
/** About the width of a caption figure's character, in px, to tell whether labels fit their column. */
const CAPTION_CHAR = 6.5;
const TARGET = 44;

/** A bar of a period still running or covered in part: lighter, with an edge that keeps its contrast. */
const SO_FAR = 'border border-chart-primary bg-chart-primary/50';

export function CategoryBars({
  bars,
  average,
  currency,
  onOpen,
}: {
  bars: CategoryBar[];
  /** Cents in an average month; no line without it. */
  average: number | null;
  currency: string | null;
  onOpen: (bar: CategoryBar) => void;
}) {
  const {ref, width} = useWidth();
  const axis = axisFormatter(currency);
  const ticks = axisTicks(0, Math.max(0, average ?? 0, ...bars.map((bar) => bar.cents)));
  const top = ticks[ticks.length - 1] * 100;
  const height = (cents: number) => `${Math.max(0, (cents / top) * 100)}%`;
  const column = width / bars.length;
  // Every nth tick, so the longest one fits; a bar opens only while it is a full target.
  const step = Math.max(
    1,
    Math.ceil((Math.max(...bars.map((bar) => bar.tick.length)) * CAPTION_CHAR + 4) / (column || 1)),
  );
  const linked = column >= TARGET;
  const partial = bars.filter((bar) => !bar.complete);
  const unit = bars[0].unit;

  return (
    <div className='grid gap-3'>
      <div className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-2'>
        <div aria-hidden='true' className='relative mb-5'>
          {/* Sizes the column to the widest label; the labels drawn sit level with their gridlines. */}
          <div className='invisible flex h-0 flex-col overflow-hidden'>
            {ticks.map((tick) => (
              <span key={tick} className='numeric text-caption'>
                {axis.format(tick)}
              </span>
            ))}
          </div>
          <div className={cn('relative', PLOT)}>
            {ticks.map((tick) => (
              <span
                key={tick}
                className='absolute right-0 translate-y-1/2 numeric text-caption text-muted-foreground'
                style={{bottom: height(tick * 100)}}
              >
                {axis.format(tick)}
              </span>
            ))}
          </div>
        </div>
        <div ref={ref} className='relative min-w-0'>
          <div aria-hidden='true' className={cn('absolute inset-x-0 top-0', PLOT)}>
            {ticks.map((tick) => (
              <span
                key={tick}
                className='absolute inset-x-0 border-t'
                style={{bottom: height(tick * 100)}}
              />
            ))}
          </div>
          <ol
            aria-label={`Spent per ${unit}, ${bars[0].name} to ${bars[bars.length - 1].name}`}
            className='relative flex'
          >
            {bars.map((bar, index) => {
              const label = `${bar.name}${bar.complete ? '' : ' so far'}: ${wholeCents(bar.cents, currency)}`;
              const plot = (
                <span
                  aria-hidden='true'
                  className={cn('flex items-end justify-center group-hover:bg-muted/60', PLOT)}
                >
                  <span
                    className={cn(
                      'w-3/5 max-w-6 rounded-t-sm',
                      bar.complete ? 'bg-chart-primary' : SO_FAR,
                    )}
                    style={{height: height(bar.cents)}}
                  />
                </span>
              );
              // The tick stays outside the link, as visible text inside a link must be part of its name (WCAG 2.5.3);
              // the link's ::before still covers it, so clicking it opens the bar.
              return (
                <li key={bar.key} className='relative flex min-w-0 flex-1 flex-col items-stretch'>
                  {linked ? (
                    <a
                      href={bar.href}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
                          return;
                        event.preventDefault();
                        onOpen(bar);
                      }}
                      aria-label={label}
                      className='group flex flex-col items-stretch rounded-sm before:absolute before:inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
                    >
                      {plot}
                    </a>
                  ) : (
                    <div className='flex flex-col items-stretch'>
                      <span className='sr-only'>{label}</span>
                      {plot}
                    </div>
                  )}
                  <span
                    aria-hidden='true'
                    className='mt-1 h-4 overflow-visible text-center text-caption whitespace-nowrap text-muted-foreground'
                  >
                    {index % step === (bars.length - 1) % step ? bar.tick : ''}
                  </span>
                </li>
              );
            })}
          </ol>
          {average !== null && average > 0 && (
            <div
              aria-hidden='true'
              className={cn('pointer-events-none absolute inset-x-0 top-0', PLOT)}
            >
              <span
                data-mark='average'
                className='absolute inset-x-0 border-t-2 border-dashed border-foreground'
                style={{bottom: height(average)}}
              />
            </div>
          )}
        </div>
      </div>
      <ul className='flex flex-wrap gap-x-4 gap-y-1 text-body-small text-muted-foreground'>
        {average !== null && average > 0 && (
          <li className='flex items-center gap-1.5'>
            <span aria-hidden='true' className='w-4 border-t-2 border-dashed border-foreground' />
            Average month
          </li>
        )}
        {partial.map((bar) => (
          <li key={bar.key} className='flex items-center gap-1.5'>
            <span aria-hidden='true' className={cn('size-2.5 rounded-xs', SO_FAR)} />
            {bar.name} so far
          </li>
        ))}
      </ul>
    </div>
  );
}

const BONES = [34, 52, 41, 60, 28, 47, 55, 38, 63, 44, 50, 30];

export function CategoryBarsLoading() {
  return (
    <div aria-hidden='true' className='grid gap-3'>
      <div className='grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2'>
        <span />
        <div className={cn('mb-5 flex items-end border-b', PLOT)}>
          {BONES.map((height, index) => (
            <span key={index} className='flex flex-1 justify-center' style={{height: `${height}%`}}>
              <Bone className='h-full w-3/5 max-w-6 rounded-t-sm' />
            </span>
          ))}
        </div>
      </div>
      <span className='text-body-small'>
        <TextBone className='w-[8em]' />
      </span>
    </div>
  );
}
