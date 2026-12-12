import {Link} from '@tanstack/react-router';
import {
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {ChartSlider} from '@/features/dashboard/components/chart-slider';
import {ChartTable} from '@/features/dashboard/components/chart-table';
import {Readout, ReadoutRow, ReadoutTitle} from '@/features/dashboard/components/data-tip';
import {signed, wholeCents} from '@/features/dashboard/utils/format';
import {formatMonth} from '@/features/dashboard/utils/month';
import {usePinRelease} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

import type {InsightsSearch} from '../types/insights-search';
import {type CashFlowMonth, type LeftOverScale, leftOverScale} from '../utils/cash-flow-months';

export const PLOT = 'h-44';
/** The narrowest month that is a link of its own, in px; narrower, the months only read out. */
const TARGET = 44;

const isEnded = ({state}: CashFlowMonth) => state === 'whole' || state === 'part';

/**
 * One bar per month around zero. Pointing at a month, focusing it or tapping it reads it out; where the months are wide
 * enough each is a link to its own period, and on a phone the chart is one control the arrow keys move along.
 */
export function LeftOverBars({
  months,
  usual,
  currency,
  isChosen,
  searchOf,
}: {
  months: CashFlowMonth[];
  /** Cents in a usual month; no line without it. */
  usual: number | null;
  currency: string | null;
  isChosen: (month: string) => boolean;
  searchOf: (month: string) => InsightsSearch;
}) {
  const {ref, width} = useWidth();
  const [active, setActive] = useState<string | null>(null);
  const release = useCallback(() => setActive(null), []);
  usePinRelease(active !== null, ref, release);

  const scale = leftOverScale(
    months.filter(isEnded).map(({leftOver}) => leftOver),
    usual,
  );
  const withData = months.flatMap((month, at) => (month.state === 'empty' ? [] : [at]));
  const rest = withData.length - 1;
  const read = withData.indexOf(months.findIndex(({month}) => month === active));
  const linked = width / months.length >= TARGET;
  const index = months.findIndex(({month}) => month === active);
  const shown = months[index];
  const plot = (
    <>
      <span
        aria-hidden='true'
        className='absolute inset-x-0 border-t'
        style={{top: positionOf(0, scale)}}
      />
      {usual !== null && Math.abs(usual) <= scale.reach && (
        <UsualLine top={positionOf(usual, scale)} />
      )}
    </>
  );
  const column = (month: CashFlowMonth, link?: ReactNode) => (
    <li
      key={month.month}
      data-testid='left-over-month'
      data-state={month.state}
      aria-hidden={link === undefined || undefined}
      className='relative min-w-0 flex-1'
    >
      <span
        aria-hidden='true'
        className={cn('relative block rounded-sm', PLOT, month.month === active && 'bg-sunk')}
      >
        <Bar month={month} scale={scale} chosen={isChosen(month.month)} />
      </span>
      <MonthLabel
        month={month.month}
        chosen={isChosen(month.month)}
        dimmed={month.state === 'empty'}
      />
      {link}
    </li>
  );
  const columns = (
    <ol aria-hidden='true' className='flex'>
      {months.map((month) => column(month))}
    </ol>
  );
  return (
    <div
      ref={ref}
      className='relative mt-4'
      onKeyDown={(event) => event.key === 'Escape' && setActive(null)}
    >
      <div className={cn('absolute inset-x-0 top-0', PLOT)}>{plot}</div>
      {!linked && rest < 0 && columns}
      {linked && (
        <ol aria-label='Left over per month' className='relative flex'>
          {months.map((month) =>
            column(
              month,
              month.state === 'empty' ? undefined : (
                <MonthLink
                  label={readingOf(month, currency)}
                  search={searchOf(month.month)}
                  active={month.month === active}
                  onActive={(next) =>
                    setActive((current) => {
                      if (next) return month.month;
                      // Leaving one month keeps another's reading, shown by focus.
                      return current === month.month ? null : current;
                    })
                  }
                />
              ),
            ),
          )}
        </ol>
      )}
      {!linked && rest >= 0 && (
        <>
          <ChartSlider
            label='Left over per month'
            count={withData.length}
            rest={rest}
            active={read < 0 ? null : read}
            valueText={readingOf(months[withData[read < 0 ? rest : read]], currency)}
            indexAt={(share) => {
              const at = withData.indexOf(
                Math.min(months.length - 1, Math.floor(share * months.length)),
              );
              return at < 0 ? null : at;
            }}
            onActive={(at) => setActive(at === null ? null : months[withData[at]].month)}
          >
            {columns}
          </ChartSlider>
          <ChartTable
            caption='Left over per month'
            columns={['Month', 'Left over', 'In', 'Out']}
            rows={withData.map((at) => {
              const month = months[at];
              const note = noteOf(month);
              return {
                key: month.month,
                cells: [
                  `${formatMonth(month.month)}${note ? `, ${note}` : ''}`,
                  signed(month.leftOver, currency),
                  wholeCents(month.income, currency),
                  wholeCents(month.spending, currency),
                ],
              };
            })}
          />
        </>
      )}
      {shown && shown.state !== 'empty' && (
        <div
          aria-hidden='true'
          data-testid='left-over-reading'
          className='pointer-events-none absolute -top-2 z-10 max-w-full'
          // Shifted by its share of its own width, so it stays inside the chart at both ends.
          style={{
            left: `${(index / (months.length - 1)) * 100}%`,
            transform: `translate(-${(index / (months.length - 1)) * 100}%, -100%)`,
          }}
        >
          <Readout>
            <ReadoutTitle note={noteOf(shown)}>{formatMonth(shown.month)}</ReadoutTitle>
            <ReadoutRow label='Left over' value={signed(shown.leftOver, currency)} strong />
            <ReadoutRow label='In' value={wholeCents(shown.income, currency)} />
            <ReadoutRow label='Out' value={wholeCents(shown.spending, currency)} />
          </Readout>
        </div>
      )}
    </div>
  );
}

export function MonthLabel({
  month,
  chosen = false,
  dimmed = false,
}: {
  month: string;
  chosen?: boolean;
  dimmed?: boolean;
}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        '@container block pt-1.5 text-center text-caption text-muted-foreground',
        chosen && 'font-medium text-foreground',
        dimmed && 'opacity-40',
      )}
    >
      <span className='@min-[2.25em]:hidden'>{formatMonth(month, 'MMMMM')}</span>
      <span className='hidden @min-[2.25em]:inline'>{formatMonth(month, 'MMM')}</span>
    </span>
  );
}

function noteOf({state}: CashFlowMonth) {
  if (state === 'running') return 'so far';
  return state === 'part' ? 'part of the month' : undefined;
}

function readingOf(month: CashFlowMonth, currency: string | null) {
  const note = noteOf(month);
  const amounts = [
    `${signed(month.leftOver, currency)} left over`,
    `${wholeCents(month.income, currency)} in`,
    `${wholeCents(month.spending, currency)} out`,
  ];
  return `${formatMonth(month.month)}${note ? `, ${note}` : ''}: ${amounts.join(', ')}`;
}

/** How far down the plot an amount sits. */
const positionOf = (cents: number, {top, bottom}: LeftOverScale) =>
  `${((top - cents) / (top - bottom)) * 100}%`;

function UsualLine({top}: {top: string}) {
  return (
    <span
      aria-hidden='true'
      data-testid='usual-line'
      className='absolute inset-x-0 z-1 border-t border-dashed border-muted-foreground/60'
      style={{top}}
    >
      <span className='absolute right-0 bottom-full pb-0.5 text-caption text-muted-foreground'>
        usual
      </span>
    </span>
  );
}

function Bar({
  month: {state, leftOver},
  scale,
  chosen,
}: {
  month: CashFlowMonth;
  scale: LeftOverScale;
  chosen: boolean;
}) {
  if (state === 'empty') return null;
  const {top, bottom, reach} = scale;
  const running = state === 'running';
  // The scale can have room on one side of zero only.
  const up = running && (top === 0 || bottom === 0) ? top > 0 : leftOver >= 0;
  const zero = (top / (top - bottom)) * 100;
  const from = up ? {bottom: `${100 - zero}%`} : {top: `${zero}%`};
  const shape = 'absolute inset-x-0 mx-auto w-3/5 max-w-8';
  const outline = 'border border-dashed border-muted-foreground';
  // Before payday what is left over so far says little of how the month ends, so its outline stands for no amount.
  if (running)
    return (
      <span
        data-testid='left-over-bar'
        className={cn(shape, outline, 'h-5', up ? 'rounded-t-sm' : 'rounded-b-sm')}
        style={from}
      />
    );
  const cut = Math.abs(leftOver) > reach;
  return (
    <span
      data-testid='left-over-bar'
      data-cut={cut || undefined}
      className={cn(
        shape,
        up ? 'rounded-t-sm' : 'rounded-b-sm',
        leftOver !== 0 && 'min-h-0.5',
        state === 'part' && leftOver !== 0 && outline,
        state === 'whole' && (up ? 'bg-chart-in' : 'bg-warning'),
        !chosen && 'opacity-55',
        cut &&
          (up
            ? 'mask-[linear-gradient(to_bottom,transparent,black_1rem)]'
            : 'mask-[linear-gradient(to_top,transparent,black_1rem)]'),
      )}
      style={{...from, height: `${(Math.min(Math.abs(leftOver), reach) / (top - bottom)) * 100}%`}}
    />
  );
}

function MonthLink({
  label,
  search,
  active,
  onActive,
}: {
  label: string;
  search: InsightsSearch;
  active: boolean;
  onActive: (active: boolean) => void;
}) {
  // A tap also focuses the link before its click, so what was shown has to be read as the finger lands.
  const tap = useRef<{shown: boolean} | null>(null);
  return (
    <Link
      to='/insights'
      search={search}
      resetScroll={false}
      aria-label={label}
      className='absolute inset-0 rounded-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
      onPointerDown={(event) => {
        tap.current = event.pointerType === 'mouse' ? null : {shown: active};
      }}
      onPointerEnter={(event) => event.pointerType === 'mouse' && onActive(true)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && onActive(false)}
      onFocus={() => onActive(true)}
      onBlur={(event: FocusEvent) => event.relatedTarget && onActive(false)}
      onClick={(event: MouseEvent) => {
        const firstTap = tap.current?.shown === false && event.detail > 0;
        tap.current = null;
        if (!firstTap) return;
        event.preventDefault();
        onActive(true);
      }}
    />
  );
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);
  return {ref, width};
}
