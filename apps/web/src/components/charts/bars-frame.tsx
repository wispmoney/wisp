import {ChevronRight} from 'lucide-react';
import {Fragment, type MouseEventHandler, type ReactNode, type RefObject} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {BoneOver, LineBone} from '@/components/core/line-bone';
import {TEXT_LOOK, TEXT_ROOM} from '@/components/core/text-look';
import {WidestLabel} from '@/components/core/widest-label';
import {cn} from '@/utils/cn';

import {barPath} from './bar-shapes';
import {
  type BarSeries,
  type BarsLook,
  type BesideBars,
  type FiguresOfBar,
  type LinkLabel,
  MISSING_DAYS,
  PERIODS,
  type PeriodBar,
  barShade,
  figuresOf,
  hasMissingDays,
  isKnown,
  nameBesideFigures,
} from './period-bar';
import {ChartRoom} from './plot-frame';

const LONGEST_NAME = '28 Sep – 4 Oct 2026';
const LONGEST_WEEK = '28 Dec 2026 – 3 Jan 2027';
const SWITCHED = [PERIODS.week.title, PERIODS.month.title, PERIODS.year.title];
const LARGEST_ROOM = {cents: -99_999_999, counts: 99_999};
const NONE: readonly PeriodBar[] = [];
const MARK = {width: 8, height: 12};

type BarsFrameProps = BarsLook & {
  bars?: readonly PeriodBar[];
  at?: number;
  isLoading?: boolean;
  isGrey?: boolean;
  linkRef?: RefObject<HTMLAnchorElement | null>;
  tableInHeading?: boolean;
  onTable?: MouseEventHandler<HTMLButtonElement>;
  children: ReactNode;
};

export function BarsFrame({
  series,
  beside = [],
  currency,
  linkLabel,
  by,
  bars = NONE,
  at = 0,
  isLoading = false,
  isGrey = false,
  linkRef,
  tableInHeading = false,
  onTable,
  children,
}: BarsFrameProps) {
  const line = {series, currency};
  const steps = beside.filter(({drawnAs}) => drawnAs === 'steps');
  const hasLink =
    linkLabel !== undefined && (isLoading || bars.some((bar) => isKnown(bar) && bar.link));
  const legend = series.length + steps.length > 1 && (
    <HoldRoom room={[<Legend key='full' series={series} steps={steps} />]}>
      {isGrey ? <LineBone className='h-3 w-24' /> : <Legend series={series} steps={steps} />}
    </HoldRoom>
  );
  return (
    <div className='@container font-text'>
      <HoldRoom
        room={[<BarReadingRoom key='widest' bars={bars} beside={beside} by={by} {...line} />]}
      >
        {isLoading ? (
          <span className='flex min-h-control items-center'>
            <LineBone className='h-3 w-40' />
          </span>
        ) : (
          <div data-chart-reading=''>
            <BarReading bar={bars[at]} beside={beside} at={at} {...line} />
          </div>
        )}
      </HoldRoom>
      {children}
      {hasLink && legend && <div className='flex min-h-link items-center'>{legend}</div>}
      {(hasLink || legend || !tableInHeading) && (
        <div className='flex min-h-link flex-wrap items-center justify-between gap-x-4 wide:pointer-coarse:pb-1.25'>
          {hasLink ? <BarLink bar={bars[at]} label={linkLabel} linkRef={linkRef} /> : legend}
          {!tableInHeading && (
            <span className='ml-auto'>
              <TableButton by={by} isGrey={isGrey} onTable={onTable} />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function BarReadingRoom({
  bars = NONE,
  beside = [],
  by,
  series,
  currency,
}: Omit<BarsLook, 'linkLabel'> & {bars?: readonly PeriodBar[]}) {
  const values = bars.filter(isKnown).flatMap((bar) => bar.values);
  const roomFor = (known: readonly number[]) => {
    const room = currency === null ? LARGEST_ROOM.counts : LARGEST_ROOM.cents;
    return Math.sign(room) * Math.max(Math.abs(room), ...known.map(Math.abs));
  };
  const widest: PeriodBar = {
    key: 'widest',
    tick: '',
    name: by !== 'payment' && currency !== null ? LONGEST_WEEK : LONGEST_NAME,
    state: 'partly-covered',
    values: series.map(() => roomFor(values)),
  };
  return (
    <BarReading
      bar={widest}
      beside={beside.map((one) => ({...one, values: [roomFor(one.values)]}))}
      at={0}
      series={series}
      currency={currency}
    />
  );
}

export function TableButton({
  by,
  isGrey = false,
  onTable,
}: Pick<BarsFrameProps, 'by' | 'isGrey' | 'onTable'>) {
  const button = (
    <Button variant='text' disabled={!onTable} onClick={onTable}>
      <WidestLabel labels={by === 'payment' ? [] : SWITCHED} className='justify-items-end'>
        {PERIODS[by].title}
      </WidestLabel>
    </Button>
  );
  return isGrey ? <BoneOver>{button}</BoneOver> : button;
}

type LoadingBarsProps = BarsLook &
  Pick<BarsFrameProps, 'isGrey' | 'tableInHeading'> & {count: number};

export function LoadingBars({count, ...look}: LoadingBarsProps) {
  return (
    <BarsFrame isLoading {...look}>
      <ChartRoom loadingIn={look.currency} bars={count} />
    </BarsFrame>
  );
}

function BarReading({bar, ...shown}: FiguresOfBar & {bar: PeriodBar | undefined}) {
  const figures = figuresOf(bar, shown);
  return (
    <p className='flex min-h-control flex-wrap content-start items-center gap-x-3 pt-2 pb-1.5 text-control text-ink-quiet tabular-nums wide:pt-1.25'>
      {bar && <span>{nameBesideFigures(bar)}</span>}
      {figures.map(({label, words}) => (
        <Fragment key={label}>
          {' '}
          <span>
            {figures.length > 1 && `${label} `}
            <b className='font-semibold text-ink'>
              <MoneyWords size='control'>{words}</MoneyWords>
            </b>
          </span>
        </Fragment>
      ))}
      {bar && figures.length === 0 && (
        <>
          {' '}
          <span>No data</span>
        </>
      )}
      {bar && hasMissingDays(bar) && (
        <>
          {' '}
          <span>{MISSING_DAYS}</span>
        </>
      )}
    </p>
  );
}

function BarLink({
  bar,
  label,
  linkRef,
}: {
  bar: PeriodBar | undefined;
  label: LinkLabel;
  linkRef?: RefObject<HTMLAnchorElement | null>;
}) {
  const chosen = bar && isKnown(bar) ? bar : undefined;
  const chevron = <ChevronRight aria-hidden />;
  return (
    <span className='grid justify-items-start *:col-start-1 *:row-start-1'>
      {(typeof label === 'string' ? [label] : label.room).map((words) => (
        <span
          key={words}
          aria-hidden
          className={cn(TEXT_LOOK, TEXT_ROOM, 'invisible inline-flex items-center font-text')}
        >
          <span data-label={words} className='after:content-[attr(data-label)]' />
          {chevron}
        </span>
      ))}
      {chosen?.link && (
        <TextLink ref={linkRef} {...chosen.link} trailingIcon={chevron}>
          {typeof label === 'string' ? label : label.of(chosen)}
        </TextLink>
      )}
    </span>
  );
}

function BarMark({series}: {series: BarSeries}) {
  const {width, height} = MARK;
  return (
    <svg aria-hidden data-bar-mark='' width={width} height={height} className='shrink-0'>
      <path d={barPath({left: 0, width}, height, 0, 0)} style={{fill: barShade(series, 'tip')}} />
    </svg>
  );
}

function Legend({series, steps}: {series: readonly BarSeries[]; steps: readonly BesideBars[]}) {
  if (series.length + steps.length < 2) return null;
  return (
    <ul className='flex flex-wrap gap-x-4 text-detail text-ink-quiet *:flex *:items-center *:gap-1.5'>
      {series.map((one) => (
        <li key={one.label}>
          <BarMark series={one} />
          {one.label}
        </li>
      ))}
      {steps.map(({label}) => (
        <li key={label}>
          <i aria-hidden className='w-4.25 border-t-2 border-ink' />
          {label}
        </li>
      ))}
    </ul>
  );
}
