import {ChevronRight} from 'lucide-react';
import {useMemo, useState} from 'react';

import {type ComparedEnd, LineChart} from '@/components/charts/line-chart';
import {ChartRoom} from '@/components/charts/plot-frame';
import type {ZeroLine} from '@/components/charts/value-scale';
import {Button, TextLink} from '@/components/core/button';
import {BoneOver, WordBone} from '@/components/core/line-bone';
import {useLeavePage, useOpenerLinks} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {dayLabel, longDayLabel} from '@/utils/day-labels';
import {HIDDEN_AMOUNT, areAmountsHidden} from '@/utils/hidden-amounts';
import {centsMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {ReadDay} from '../hooks/use-read-day';
import {onlyDay} from '../utils/line-room';
import {
  type ReadingDay,
  type ReadingDays,
  comingDays,
  lastCoveredPeriod,
  placesOf,
} from '../utils/reading-days';
import {DayByDay, type DayLinks, type DayNames} from './day-by-day';
import {DayLine, type LineRoom, NothingOn} from './day-line';

export type LineWords = LineRoom & {
  chart: string;
  spoken: (amount: string) => string;
  compared: string;
  comparedEnd?: ComparedEnd;
  only?: (day: ReadingDay) => string;
  nothing?: (day: string) => string;
  row?: (day: ReadingDay) => string;
  tableTitles?: string[];
  table: DayNames;
};

type ReadingLineProps = {
  name: `${string}-chart`;
  part: string;
  read: ReadDay;
  pickedDay: PickedDay;
  isLoading: boolean;
  loadingDates?: string[];
  axis?: ReadingDays['axis'];
  roomFor?: Pick<ReadingDays, 'days' | 'axis'>;
  currency: string | null;
  fallbackCurrency: string;
  words: LineWords;
  linksOf: (day: ReadingDay) => DayLinks;
  isDated?: boolean;
  periodStart?: (date: string) => string;
  isRunning?: boolean;
  drawsCompared?: boolean;
  nameOf?: (date: string) => string;
  zero?: ZeroLine;
  pageStep?: number;
  hasNoChart?: boolean;
};

const NO_ROOM = {days: []};

export function ReadingLine({
  name,
  part,
  read: {days, day, at, pointed, setPointed, isPicked, dayToPick},
  pickedDay,
  isLoading,
  loadingDates,
  axis,
  roomFor = NO_ROOM,
  currency,
  fallbackCurrency,
  words,
  linksOf,
  isDated = false,
  periodStart = String,
  isRunning = false,
  drawsCompared = false,
  nameOf = dayLabel,
  zero,
  pageStep,
  hasNoChart = false,
}: ReadingLineProps) {
  const {chart, save} = pickedDay;
  const leave = useLeavePage();
  const linkFrom = useOpenerLinks(part);
  const [tableOpen, setTableOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const linked = day && lastCoveredPeriod(days, day, periodStart);
  const links = linked && linksOf(linked);
  const isSaid = linked?.hasNothing && words.nothing !== undefined;
  const opensDay = linked?.known && !isSaid && (words.only !== undefined || linked.only !== null);

  const [points, roomPoints] = useMemo(() => {
    const pointsOf = ({days: all, axis}: Pick<ReadingDays, 'days' | 'axis'>) => {
      const coming = comingDays({days: all, axis});
      const places = placesOf([...all, ...coming], periodStart);
      const read = all.map(({date, through, compared, lacksRate, carriedFrom}, index) => ({
        key: date,
        place: places[index],
        label: nameOf(date),
        value: through,
        isBlank: lacksRate,
        isCarried: carriedFrom !== undefined,
        compared: drawsCompared ? (axis?.[index]?.compared ?? compared) : undefined,
      }));
      const ahead = coming.map(({date, compared}, index) => ({
        key: date,
        place: places[all.length + index],
        label: nameOf(date),
        value: null,
        compared: drawsCompared ? compared : undefined,
        isAhead: true,
      }));
      return [...read, ...ahead];
    };
    return [pointsOf({days, axis}), pointsOf(roomFor)] as const;
  }, [days, axis, roomFor, nameOf, drawsCompared, periodStart]);

  const chartOf = () => {
    if (!hasNoChart && !isLoading && currency && days.length > 0)
      return (
        <LineChart
          ref={chart}
          data-report-opener='chart'
          data-testid={name}
          points={points}
          roomFor={roomPoints}
          zero={zero}
          running={isRunning}
          pageStep={pageStep}
          comparedEnd={words.comparedEnd}
          at={at}
          pointed={pointed}
          onPoint={setPointed}
          isPicked={isPicked}
          currency={currency}
          label={words.chart}
          valueText={valueText(days[at], currency, words)}
          onPick={(index) => {
            const picked = index === null ? undefined : days[index];
            pickedDay.read(picked && dayToPick(picked.date));
          }}
          onSettle={save}
          onOpen={() => {
            if (!day?.known || !links) return;
            const rows = {to: '/transactions', search: links.through ?? links.only} as const;
            leave({part, name: 'chart'}, rows, pickedDay.takeAlong(pickedDay.day));
          }}
        />
      );
    return (
      <ChartRoom
        {...(isLoading
          ? {
              loadingIn: fallbackCurrency,
              dates: loadingDates?.map((date) => ({key: date, label: nameOf(date)})),
            }
          : {})}
      />
    );
  };

  return (
    <>
      {chartOf()}
      <DayLine
        longest={words.longest}
        tableTitles={words.tableTitles}
        nothing={words.nothing}
        currency={currency ?? fallbackCurrency}
        link={
          <>
            {isLoading && <WordBone className='w-40 text-link' />}
            {linked?.hasNothing && <NothingOn day={linked} nothing={words.nothing} />}
            {opensDay && links && linked && currency && (
              <TextLink
                {...linkFrom('only', {to: '/transactions', search: links.only})}
                data-testid='only-day-link'
                trailingIcon={<ChevronRight aria-hidden />}
              >
                {onlyDay({day: linked, only: words.only}, currency)}
              </TextLink>
            )}
          </>
        }
        table={
          <>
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
          </>
        }
      />
      {!isLoading && currency && (
        <DayByDay
          {...words.table}
          open={tableOpen}
          opener={opener}
          onClose={() => setTableOpen(false)}
          days={days}
          currency={currency}
          nameOf={words.row ?? (({date}) => nameOf(date))}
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
}

function valueText(day: ReadingDay | undefined, currency: string, words: LineWords) {
  if (!day) return '';
  if (day.carriedFrom)
    return `${longDayLabel(day.date)}, no data after ${longDayLabel(day.carriedFrom)}`;
  if (day.through === null)
    return `${longDayLabel(day.date)}, ${(words.table.noData ?? 'No data').toLowerCase()}`;
  if (areAmountsHidden()) return `${longDayLabel(day.date)}, ${HIDDEN_AMOUNT}`;
  const compared =
    day.compared === null ? '' : `, ${words.compared} ${centsMoney(day.compared, currency)}`;
  return `${longDayLabel(day.date)}, ${words.spoken(centsMoney(day.through, currency))}${compared}`;
}
