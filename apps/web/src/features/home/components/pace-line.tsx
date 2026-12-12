import type {SpendingPace} from '@wisp/contracts';
import {useState} from 'react';

import {ChartSlider} from '@/features/dashboard/components/chart-slider';
import {ChartTable} from '@/features/dashboard/components/chart-table';
import {Readout} from '@/features/dashboard/components/data-tip';
import {wholeCents} from '@/features/dashboard/utils/format';
import {formatMonth} from '@/features/dashboard/utils/month';
import {cn} from '@/utils/cn';

import {LINE_HEIGHT, LINE_WIDTH, paceLine} from '../utils/pace-line';

/**
 * The month as one line over the usual one; days still to come are empty. Pointing at it, tapping it or moving along it
 * with the arrow keys reads one day.
 */
export function PaceLine({pace}: {pace: SpendingPace}) {
  const [picked, setPicked] = useState<number | null>(null);
  const line = paceLine(pace);
  if (!line) return null;

  const {days, spent, usual} = line;
  const at = picked === null ? null : Math.min(days, picked);
  const money = (cents: number) => wholeCents(cents, pace.baseCurrency);
  const month = formatMonth(pace.month, 'MMM');
  const reading = (day: number) => ({
    day: `${day} ${month}`,
    spent: day <= spent.length ? `${money(spent[day - 1])} spent` : null,
    usual: usual && `${money(usual[day - 1])} usual`,
    gap: line.uncovered(day) ? 'No data for this day' : null,
  });
  const {day, ...facts} = reading(at ?? spent.length);

  return (
    <>
      <ChartSlider
        label={`Spending by day in ${formatMonth(pace.month, 'MMMM')}`}
        count={days}
        rest={spent.length - 1}
        active={at === null ? null : at - 1}
        valueText={[day, ...Object.values(facts)].filter(Boolean).join(', ')}
        indexAt={(share) => Math.round(share * (days - 1))}
        onActive={(index) => setPicked(index === null ? null : index + 1)}
        data-testid='pace-line'
        className='h-20'
      >
        <svg
          aria-hidden='true'
          viewBox={`0 0 ${LINE_WIDTH} ${LINE_HEIGHT}`}
          preserveAspectRatio='none'
          className='block size-full overflow-visible'
        >
          {line.gaps.map(({from, x, width}) => (
            <rect
              key={from}
              data-testid='pace-gap'
              x={x}
              y='0'
              width={width}
              height={LINE_HEIGHT}
              fill='var(--color-sunk)'
            />
          ))}
          {line.usualPoints && (
            <polyline
              points={line.usualPoints}
              fill='none'
              stroke='var(--color-muted-foreground)'
              strokeOpacity='0.45'
              strokeWidth='1.5'
              strokeDasharray='3 4'
              vectorEffect='non-scaling-stroke'
            />
          )}
          <polyline
            points={line.spentPoints}
            fill='none'
            stroke='var(--color-chart-primary)'
            strokeWidth='2'
            strokeLinejoin='round'
            vectorEffect='non-scaling-stroke'
          />
        </svg>
        <span
          aria-hidden='true'
          className='pointer-events-none absolute size-2 -translate-1/2 rounded-full bg-chart-primary'
          style={{left: line.left(spent.length), top: line.top(spent[spent.length - 1])}}
        />
        {usual && (
          <span
            aria-hidden='true'
            className='pointer-events-none absolute right-0 text-caption text-muted-foreground'
            style={{top: `calc(${line.top(usual[days - 6])} + 4px)`}}
          >
            usual
          </span>
        )}
        {at !== null && (
          <div aria-hidden='true' className='pointer-events-none'>
            <span className='absolute inset-y-0 w-px bg-border' style={{left: line.left(at)}} />
            <div
              data-testid='pace-reading'
              className={cn(
                'absolute -top-2 z-10 -translate-y-full whitespace-nowrap',
                at > days / 2 && '-translate-x-full',
              )}
              style={{left: line.left(at)}}
            >
              <Readout>
                <span className='text-muted-foreground'>{day}</span>
                {facts.spent && <span className='numeric font-medium'>{facts.spent}</span>}
                {facts.usual && (
                  <span className='numeric text-muted-foreground'>{facts.usual}</span>
                )}
                {facts.gap && <span className='text-muted-foreground'>{facts.gap}</span>}
              </Readout>
            </div>
          </div>
        )}
      </ChartSlider>
      <ChartTable
        caption={`Spending by day in ${formatMonth(pace.month, 'MMMM')}, added up`}
        columns={['Day', 'Spent', ...(usual ? ['Usual'] : [])]}
        rows={Array.from({length: days}, (_, index) => ({
          key: String(index),
          cells: [
            `${index + 1} ${month}`,
            (line.uncovered(index + 1) && 'No data for this day') ||
              (index < spent.length && money(spent[index])),
            ...(usual ? [money(usual[index])] : []),
          ],
        }))}
      />
    </>
  );
}
