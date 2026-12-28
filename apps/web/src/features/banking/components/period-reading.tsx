import {Link} from '@tanstack/react-router';
import {ChevronRight} from 'lucide-react';
import {type ReactNode, useMemo, useState} from 'react';

import {LineChart} from '@/components/charts/line-chart';
import {ChartRoom} from '@/components/charts/plot-frame';
import type {ZeroLine} from '@/components/charts/value-scale';
import {Button, LinkEnd, TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {BoneOver, WordBone} from '@/components/core/line-bone';
import {Total, TotalBone} from '@/components/core/total';
import {useIsOutline} from '@/components/shared/use-outline';
import {useLocalDate} from '@/hooks/use-local-date';
import {type OpenerLink, useLeavePage, useOpenerLinks} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {cn} from '@/utils/cn';
import {dayLabel, daysBetween, longDayLabel} from '@/utils/day-labels';
import {type FigureText, longestOf, smallCents} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import {type ReadingDay, type ReadingDays, indexOfDay} from '../utils/reading-days';
import type {ShownPeriod} from '../utils/shown-period';
import {DayByDay, type DayLinks, type DayNames} from './day-by-day';

export type ReadingWords = {
  chart: string;
  figure?: (day: string) => string;
  spoken: (amount: string) => string;
  compared: string;
  only?: (day: ReadingDay) => string;
  nothing?: (day: string) => string;
  table: DayNames;
};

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
  inFigurePlace?: (day: ReadingDay) => ReactNode;
  delta: (day: ReadingDay | undefined) => ReactNode;
  children?: (day: ReadingDay | undefined) => ReactNode;
};

const NO_DAYS: ReadingDay[] = [];

const datesOf = (
  {start, end, isRunning}: PeriodReadingProps['period'],
  today: string,
  nameOf: (date: string) => string,
) => daysBetween(start, isRunning ? today : end).map((date) => ({key: date, label: nameOf(date)}));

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
  inFigurePlace,
  delta,
  children,
}: PeriodReadingProps) {
  const leave = useLeavePage();
  const linkFrom = useOpenerLinks(part);
  const {chart, save} = pickedDay;
  const isOutline = useIsOutline();
  const today = useLocalDate();
  const isLoading = !reading;
  const {days, counted} = reading ?? {days: NO_DAYS, counted: null};
  const found = indexOfDay(days, pickedDay.day);
  const picked = found >= 0 ? found : null;
  const [pointed, setPointed] = useState<number | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const restIndex = counted ? days.indexOf(counted) : days.length - 1;
  const at = picked ?? restIndex;
  const dayToPick = (date: string) =>
    !figuresAtRest && date === days[restIndex]?.date ? undefined : date;
  const day: ReadingDay | undefined = days[pointed ?? at];
  const isRead = pointed === null ? picked !== null : day && dayToPick(day.date) !== undefined;
  const links = day && linksOf(day);

  const toRows = (name: 'figure' | 'only', search: DayLinks['only']) =>
    linkFrom(name, {to: '/transactions', search});

  const [points, roomPoints] = useMemo(
    () =>
      [days, roomFor].map((all) =>
        all.map(({date, through, compared, lacksRate}) => ({
          key: date,
          label: nameOf(date),
          value: through,
          isBlank: lacksRate,
          compared: drawsCompared ? compared : undefined,
        })),
      ),
    [days, roomFor, nameOf, drawsCompared],
  );
  const longest = useMemo(
    () => longestFigure(currency, [...days, ...roomFor]),
    [currency, days, roomFor],
  );

  const read = (
    <>
      {above &&
        (isRoomKnown ? (
          above(isRead ? day : null)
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
        isPicked={picked !== null}
        figuresAtRest={figuresAtRest}
        figureRoom={figureRoom}
        reasonRoom={reasonRoom}
        inFigurePlace={day && inFigurePlace?.(day)}
        link={day?.known && links?.through ? toRows('figure', links.through) : undefined}
        onReset={pickedDay.reset}
      />
      {delta(day)}
      {!hasNoChart && !isLoading && currency && days.length > 0 ? (
        <LineChart
          ref={chart}
          data-report-opener='chart'
          data-testid={`${view}-chart`}
          points={points}
          roomFor={roomPoints}
          zero={zero}
          pageStep={pageStep}
          at={at}
          pointed={pointed}
          onPoint={setPointed}
          isPicked={picked !== null}
          currency={currency}
          label={words.chart}
          valueText={valueText(days[at], currency, words)}
          onPick={(index) =>
            pickedDay.read(index === null ? undefined : dayToPick(days[index].date))
          }
          onSettle={save}
          onOpen={() => {
            if (!day?.known || !links) return;
            const rows = {to: '/transactions', search: links.through ?? links.only} as const;
            leave({part, name: 'chart'}, rows, pickedDay.takeAlong(pickedDay.day));
          }}
        />
      ) : (
        <ChartRoom
          loadingIn={isLoading ? fallbackCurrency : undefined}
          dates={isOutline || areDatesKnown ? datesOf(period, today, nameOf) : undefined}
        />
      )}
      <div className='flex justify-between gap-x-4 gap-y-1 font-text @max-day-line:flex-col @max-day-line:items-start'>
        <div className='@container flex min-h-day-line w-full min-w-0 flex-1 items-center [--figure-beside:--spacing(5)]'>
          {isLoading && <WordBone className='w-40 text-link' />}
          {day?.hasNothing && words.nothing && (
            <p className='text-link text-ink-quiet'>{words.nothing(dayLabel(day.date))}</p>
          )}
          {links && currency && day?.known && !day.hasNothing && (
            <TextLink {...toRows('only', links.only)} data-testid='only-day-link'>
              <OnlyDay day={day} currency={currency} words={words} />
            </TextLink>
          )}
        </div>
        <div className='flex min-h-link shrink-0 items-center'>
          {isLoading && (
            <span className='text-link'>
              <BoneOver>{words.table.title}</BoneOver>
            </span>
          )}
          {day && currency && !hasNoChart && (
            <Button
              variant='text'
              data-report-opener='daily'
              onClick={(event) => {
                setOpener(event.currentTarget);
                setTableOpen(true);
              }}
            >
              {words.table.title}
            </Button>
          )}
        </div>
      </div>
      {children?.(day)}
      {!isLoading && currency && (
        <DayByDay
          {...words.table}
          open={tableOpen}
          opener={opener}
          onClose={() => setTableOpen(false)}
          days={days}
          currency={currency}
          nameOf={nameOf}
          isDated={isDated}
          linksOf={linksOf}
          onOpen={(date, to, event) => {
            if (opensNewTab(event)) return;
            event.preventDefault();
            setTableOpen(false);
            leave(
              {part, name: 'daily'},
              {to: '/transactions', search: to},
              pickedDay.takeAlong(dayToPick(date)),
            );
          }}
        />
      )}
    </>
  );
  return failed ? <HoldRoom room={[read]}>{failed}</HoldRoom> : read;
}

function OnlyDay({day, currency, words}: {day: ReadingDay; currency: string; words: ReadingWords}) {
  const end = <ChevronRight aria-hidden />;
  if (words.only || day.only === null)
    return (
      <span>
        {words.only?.(day)}
        <LinkEnd icon={end}>{'\u2060'}</LinkEnd>
      </span>
    );
  return (
    <span>
      On {dayLabel(day.date)}:{' '}
      <LinkEnd icon={end}>
        <MoneyWords size='link'>{centsMoney(day.only, currency)}</MoneyWords>
      </LinkEnd>
    </span>
  );
}

function valueText(day: ReadingDay | undefined, currency: string, words: ReadingWords) {
  if (!day) return '';
  if (day.through === null)
    return `${longDayLabel(day.date)}, ${(words.table.noData ?? 'No data').toLowerCase()}`;
  const compared =
    day.compared === null ? '' : `, ${words.compared} ${centsMoney(day.compared, currency)}`;
  return `${longDayLabel(day.date)}, ${words.spoken(centsMoney(day.through, currency))}${compared}`;
}

function longestFigure(currency: string | null, days: ReadingDay[]): FigureText {
  return longestOf(
    days.flatMap(({through}) =>
      through === null || !currency ? [] : [smallCents(through / 100, currency)],
    ),
  );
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
          aria-label={`${words.figure(longDayLabel(day.date))}, ${centsMoney(day.through!, currency)}. Show these transactions`}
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
  const besideReset = (content: ReactNode) => (
    <div className='flex items-center gap-x-reading-gap'>
      <div className='@container min-h-total min-w-0 flex-1 content-center [--figure-beside:--spacing(7)]'>
        {content}
      </div>
      <Button
        variant='text'
        className={cn('ml-auto shrink-0', !isPicked && 'invisible')}
        onClick={onReset}
      >
        Reset
      </Button>
    </div>
  );
  const line = isAtRest ? (
    <div className='grid min-h-total items-end'>{figuresAtRest}</div>
  ) : (
    besideReset(figure())
  );
  const room = [figureRoom, ...reasonRoom.map((words) => besideReset(<Reason>{words}</Reason>))];
  return (
    <div className={cn('grid min-h-reading', isAtRest ? 'items-end' : 'items-center')}>
      <HoldRoom room={room}>{line}</HoldRoom>
    </div>
  );
}

const Reason = ({children}: {children: ReactNode}) => (
  <span className='font-text text-detail text-balance text-ink-quiet'>{children}</span>
);
