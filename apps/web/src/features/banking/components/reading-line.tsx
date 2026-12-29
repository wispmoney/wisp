import {ChevronRight} from 'lucide-react';
import {useMemo, useState} from 'react';

import {EmptyChart} from '@/components/charts/empty-chart';
import {LineChart} from '@/components/charts/line-chart';
import {ChartRoom} from '@/components/charts/plot-frame';
import type {ZeroLine} from '@/components/charts/value-scale';
import {Button, LinkEnd, TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {BoneOver, WordBone} from '@/components/core/line-bone';
import {TEXT_LOOK, TEXT_ROOM} from '@/components/core/text-look';
import {useLeavePage, useOpenerLinks} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {cn} from '@/utils/cn';
import {dayLabel, longDayLabel} from '@/utils/day-labels';
import {HIDDEN_AMOUNT, areAmountsHidden} from '@/utils/hidden-amounts';
import {centsMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {ReadDay} from '../hooks/use-read-day';
import {LONGEST_DAY} from '../utils/line-room';
import {type ReadingDay, lastCoveredPeriod} from '../utils/reading-days';
import {DayByDay, type DayLinks, type DayNames} from './day-by-day';

export type LongestLink = {day: ReadingDay; only?: (day: ReadingDay) => string};

export type LineWords = {
  chart: string;
  spoken: (amount: string) => string;
  compared: string;
  only?: (day: ReadingDay) => string;
  nothing?: (day: string) => string;
  longest?: LongestLink[];
  row?: (day: ReadingDay) => string;
  noChart?: string;
  tableTitles?: string[];
  table: DayNames;
};

export type LineRoom = Pick<LineWords, 'longest' | 'tableTitles'>;

type ReadingLineProps = {
  name: `${string}-chart`;
  part: string;
  read: ReadDay;
  pickedDay: PickedDay;
  isLoading: boolean;
  loadingDates?: string[];
  roomFor?: ReadingDay[];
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

const NO_ROOM: ReadingDay[] = [];
const NO_TITLES: string[] = [];

export function ReadingLine({
  name,
  part,
  read: {days, day, at, pointed, setPointed, isPicked, dayToPick},
  pickedDay,
  isLoading,
  loadingDates,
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

  const [points, roomPoints] = useMemo(
    () =>
      [days, roomFor].map((all) =>
        all.map(({date, through, compared, lacksRate, carriedFrom}) => ({
          key: date,
          label: nameOf(date),
          value: through,
          isBlank: lacksRate,
          carriedFrom: carriedFrom && nameOf(carriedFrom),
          compared: drawsCompared ? compared : undefined,
        })),
      ),
    [days, roomFor, nameOf, drawsCompared],
  );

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
          at={at}
          pointed={pointed}
          onPoint={setPointed}
          isPicked={isPicked}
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
      );
    if (!isLoading && words.noChart)
      return (
        <EmptyChart
          size='section'
          title={words.noChart}
          detail='It appears once your bank or a file gives one.'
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
      <div className='flex justify-between gap-x-4 gap-y-1 font-text @max-day-line:flex-col @max-day-line:items-start'>
        <div className='@container flex min-h-day-line w-full min-w-0 flex-1 items-center [--figure-beside:--spacing(5)]'>
          <div className='min-w-0 grow'>
            <HoldRoom
              room={[
                ...(words.longest ?? LONGEST_DAY).map(({day, only}, i) => (
                  <span key={i} className={cn('inline-flex items-center', TEXT_LOOK, TEXT_ROOM)}>
                    <OnlyDay day={day} currency={currency ?? fallbackCurrency} only={only} />
                  </span>
                )),
                <NothingOn key='nothing' day={LONGEST_DAY[0].day} words={words} />,
              ]}
            >
              <div className='flex h-full items-center'>
                {isLoading && <WordBone className='w-40 text-link' />}
                {linked?.hasNothing && <NothingOn day={linked} words={words} />}
                {opensDay && links && linked && currency && (
                  <TextLink
                    {...linkFrom('only', {to: '/transactions', search: links.only})}
                    data-testid='only-day-link'
                  >
                    <OnlyDay day={linked} currency={currency} only={words.only} />
                  </TextLink>
                )}
              </div>
            </HoldRoom>
          </div>
        </div>
        <div className='min-h-link shrink-0'>
          <HoldRoom
            room={(words.tableTitles ?? NO_TITLES).map((title) => (
              <span key={title} className={cn('inline-flex items-center', TEXT_LOOK, TEXT_ROOM)}>
                {title}
              </span>
            ))}
          >
            <div className='flex min-h-link items-center justify-end @max-day-line:justify-start'>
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
          </HoldRoom>
        </div>
      </div>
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

function NothingOn({day, words: {nothing}}: {day: ReadingDay; words: LineWords}) {
  return nothing && <p className='text-link text-ink-quiet'>{nothing(dayLabel(day.date))}</p>;
}

function OnlyDay({day, currency, only}: LongestLink & {currency: string}) {
  const end = <ChevronRight aria-hidden />;
  if (only || day.only === null)
    return (
      <span>
        {only?.(day)}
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
