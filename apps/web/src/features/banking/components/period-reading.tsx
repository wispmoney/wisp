import {Link} from '@tanstack/react-router';
import {ChevronRight} from 'lucide-react';
import {type ReactNode, useMemo} from 'react';

import {EmptyChart} from '@/components/charts/empty-chart';
import type {ZeroLine} from '@/components/charts/value-scale';
import type {EmptyWords} from '@/components/core/empty-text';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {Total, TotalBone} from '@/components/core/total';
import {useIsOutline} from '@/components/shared/use-outline';
import {useLocalDate} from '@/hooks/use-local-date';
import {type OpenerLink, useOpenerLinks} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {cn} from '@/utils/cn';
import {dayLabel, daysBetween, longDayLabel} from '@/utils/day-labels';
import type {FigureText} from '@/utils/figure-text';
import {spokenAmount, useAmountsHidden} from '@/utils/hidden-amounts';
import {centsMoney} from '@/utils/money';

import {useReadDay} from '../hooks/use-read-day';
import {
  type ReadingDay,
  type ReadingDays,
  coveredPoints,
  longestFigure,
} from '../utils/reading-days';
import type {ShownPeriod} from '../utils/shown-period';
import type {DayLinks} from './day-by-day';
import {FigureBesideReset, Reason} from './figure-beside-reset';
import {ReadingHead} from './reading-head';
import {type LineWords, ReadingLine} from './reading-line';
import {TooFewPoints} from './too-few-points';

export type ReadingWords = LineWords & {figure?: (day: string) => string};

const ONE_POINT_DAYS = {day: 1, week: 1, month: 28};

type PeriodReadingProps = {
  view: 'spending' | 'income' | 'left-over' | 'balance';
  part: string;
  period: Pick<ShownPeriod, 'start' | 'end' | 'isRunning'>;
  reading: Pick<ReadingDays, 'days' | 'counted'> | undefined;
  roomFor?: ReadingDay[];
  currency: string | null;
  fallbackCurrency: string;
  pickedDay: PickedDay;
  isRoomKnown: boolean;
  areDatesKnown?: boolean;
  words: ReadingWords;
  linksOf: (day: ReadingDay) => DayLinks;
  pointEach?: keyof typeof ONE_POINT_DAYS;
  isDated?: boolean;
  drawsCompared?: boolean;
  nameOf?: (date: string) => string;
  zero?: ZeroLine;
  pageStep?: number;
  failed?: ReactNode;
  above?: (picked: ReadingDay | null) => ReactNode;
  figuresAtRest?: ReactNode;
  figureRoom?: ReactNode;
  reasonRoom?: string[];
  hasNoChart?: boolean;
  hasNoLine?: boolean;
  inFigurePlace?: (day: ReadingDay) => ReactNode;
  delta: (day: ReadingDay | undefined) => ReactNode;
  nothing?: EmptyWords;
  children?: (day: ReadingDay | undefined) => ReactNode;
};

const NO_DAYS: ReadingDay[] = [];

const datesOf = ({start, end, isRunning}: PeriodReadingProps['period'], today: string) =>
  daysBetween(start, isRunning ? today : end);

export function PeriodReading({
  view,
  part,
  period,
  reading,
  roomFor = NO_DAYS,
  currency,
  fallbackCurrency,
  pickedDay,
  isRoomKnown,
  areDatesKnown = false,
  words,
  linksOf,
  pointEach = 'day',
  isDated = false,
  drawsCompared = false,
  nameOf = dayLabel,
  zero,
  pageStep,
  failed,
  above,
  figuresAtRest,
  figureRoom,
  reasonRoom = [],
  hasNoChart = false,
  hasNoLine = false,
  inFigurePlace,
  delta,
  nothing,
  children,
}: PeriodReadingProps) {
  const linkFrom = useOpenerLinks(part);
  const isOutline = useIsOutline();
  const today = useLocalDate();
  const isLoading = !reading;
  const {days, counted} = reading ?? {days: NO_DAYS, counted: null};
  const readDay = useReadDay(days, counted, pickedDay, {picksRest: Boolean(figuresAtRest)});
  const {day, isPicked, isRead} = readDay;
  const links = day && linksOf(day);
  const isOnePoint = isLoading
    ? datesOf(period, today).length <= ONE_POINT_DAYS[pointEach]
    : coveredPoints(days).length === 1;

  const hidden = useAmountsHidden();
  const longest = useMemo(
    () => longestFigure(currency, hidden ? days.slice(-1) : [...days, ...roomFor]),
    [currency, days, hidden, roomFor],
  );

  const head = (
    <ReadingHead>
      {above &&
        (isRoomKnown ? (
          above((isRead && day) || null)
        ) : (
          <div className='flex min-h-link items-center font-text text-delta'>
            <WordBone className='w-24' />
          </div>
        ))}
      <ReadingFigure
        view={view}
        words={words}
        isLoading={isLoading}
        day={day}
        currency={currency}
        longest={longest}
        isRead={isRead}
        isPicked={isPicked}
        figuresAtRest={figuresAtRest}
        figureRoom={figureRoom}
        reasonRoom={reasonRoom}
        inFigurePlace={day && inFigurePlace?.(day)}
        link={
          day?.known && links?.through
            ? linkFrom('figure', {to: '/transactions', search: links.through})
            : undefined
        }
        onReset={pickedDay.reset}
      />
      {delta(day)}
    </ReadingHead>
  );
  if (nothing)
    return (
      <EmptyChart
        {...nothing}
        room={head}
        hasNoChart={hasNoLine}
        dates={daysBetween(period.start, period.end).map((date) => ({
          key: date,
          label: nameOf(date),
        }))}
      />
    );
  const read = (
    <>
      {head}
      {!hasNoLine && isOnePoint && (
        <TooFewPoints>
          {period.isRunning
            ? `The line starts once there's a second ${pointEach}.`
            : `A line needs at least two ${pointEach}s${days.length > 1 ? ' without missing data' : ''}.`}
        </TooFewPoints>
      )}
      {!hasNoLine && !isOnePoint && (
        <ReadingLine
          name={`${view}-chart`}
          part={part}
          read={readDay}
          pickedDay={pickedDay}
          isLoading={isLoading}
          loadingDates={isOutline || areDatesKnown ? datesOf(period, today) : undefined}
          roomFor={roomFor}
          currency={currency}
          fallbackCurrency={fallbackCurrency}
          words={words}
          linksOf={linksOf}
          isDated={isDated}
          drawsCompared={drawsCompared}
          nameOf={nameOf}
          zero={zero}
          pageStep={pageStep}
          hasNoChart={hasNoChart}
        />
      )}
      {children?.(day)}
    </>
  );
  return failed ? <HoldRoom room={[read]}>{failed}</HoldRoom> : read;
}

function ReadingFigure({
  view,
  words,
  isLoading,
  day,
  currency,
  longest,
  isRead,
  isPicked,
  figuresAtRest,
  figureRoom,
  reasonRoom,
  inFigurePlace,
  link,
  onReset,
}: {
  view: PeriodReadingProps['view'];
  words: ReadingWords;
  isLoading: boolean;
  day: ReadingDay | undefined;
  currency: string | null;
  longest: FigureText;
  isRead: boolean;
  isPicked: boolean;
  figuresAtRest: ReactNode;
  figureRoom: ReactNode;
  reasonRoom: string[];
  inFigurePlace: ReactNode;
  link: OpenerLink | undefined;
  onReset: () => void;
}) {
  const amount = day?.through ?? null;
  const total = isLoading ? (
    <TotalBone />
  ) : (
    <Total
      amount={amount === null ? null : amount / 100}
      currency={currency ?? 'EUR'}
      longest={longest}
    />
  );
  const figure = () => {
    if (inFigurePlace) return <Reason>{inFigurePlace}</Reason>;
    if (link && day && currency && words.figure)
      return (
        <Link
          {...link}
          aria-label={`${words.figure(longDayLabel(day.date))}, ${spokenAmount(centsMoney(day.through!, currency))}. Show these transactions`}
          data-testid={`${view}-figure`}
          className='group hit-area inline-flex min-h-control max-w-full items-center gap-2.5 rounded-focus align-top focus-inside hit-side'
        >
          {total}
          <ChevronRight
            aria-hidden
            className='size-4.5 shrink-0 icon-stroke text-ink-quiet group-hover:text-action'
          />
        </Link>
      );
    return (
      <span
        data-testid={`${view}-figure`}
        className='inline-flex max-w-full items-center align-top'
      >
        {total}
      </span>
    );
  };
  const isAtRest = Boolean(figuresAtRest) && !isRead && !isLoading;
  const line = isAtRest ? (
    <div className='grid min-h-total items-end'>{figuresAtRest}</div>
  ) : (
    <FigureBesideReset isPicked={isPicked} onReset={onReset}>
      {figure()}
    </FigureBesideReset>
  );
  const room = [figureRoom, ...reasonRoom.map((words) => <ReasonRoom key={words} words={words} />)];
  return (
    <div className={cn('grid min-h-reading', isAtRest ? 'items-end' : 'items-center')}>
      <HoldRoom room={room}>{line}</HoldRoom>
    </div>
  );
}

export const ReasonRoom = ({words}: {words: string}) => (
  <FigureBesideReset>
    <Reason>{words}</Reason>
  </FigureBesideReset>
);
