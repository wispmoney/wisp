import {Link} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import {type ReactNode, type RefObject, useRef, useState} from 'react';

import {LineChart} from '@/components/charts/line-chart';
import {ChartRoom} from '@/components/charts/plot-frame';
import {Button, LinkEnd, TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {BoneOver, WordBone} from '@/components/core/line-bone';
import {Total, TotalBone} from '@/components/core/total';
import {type OpenerLink, useLeavePage, useOpenerLinks} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {cn} from '@/utils/cn';
import {dayLabel, longDayLabel} from '@/utils/day-labels';
import {type FigureText, longestOf, smallCents} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {Against} from '../utils/against';
import {
  type SpendingDay,
  type TransactionsSearch,
  spendingDays,
  spendingLinks,
} from '../utils/spending-days';
import {DayByDay} from './day-by-day';
import {type NewAccounts, SpendingDelta} from './spending-comparison';

type SpendingReadingProps = {
  part: string;
  today: string;
  pace: ScopedSpendingPace | undefined;
  unscoped: ScopedSpendingPace | undefined;
  room: ScopedSpendingPace[];
  startedAccounts: NewAccounts;
  fallbackCurrency: string;
  names: (id: string) => string;
  chosen: string[] | undefined;
  pickedDay: PickedDay;
  chart?: RefObject<HTMLDivElement | null>;
  noData: string;
  isRoomKnown: boolean;
  failed?: ReactNode;
  against: Against;
  above?: (picked: SpendingDay | null) => ReactNode;
  children?: ReactNode;
};

export function SpendingReading({
  part,
  today,
  pace,
  unscoped,
  room,
  startedAccounts,
  fallbackCurrency,
  names,
  chosen,
  pickedDay,
  chart: givenChart,
  noData,
  isRoomKnown,
  failed,
  against,
  above,
  children,
}: SpendingReadingProps) {
  const leave = useLeavePage();
  const linkFrom = useOpenerLinks(part);
  const compares = {against: against.value, today};
  const reading = pace && spendingDays(pace, compares);
  const days = reading?.days ?? [];
  const unscopedDays = unscoped ? spendingDays(unscoped, compares).days : [];
  const found = days.findIndex(({date}) => date === pickedDay.day);
  const picked = found >= 0 ? found : null;
  const ownChart = useRef<HTMLDivElement>(null);
  const chart = givenChart ?? ownChart;
  const [tableOpen, setTableOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const restIndex = reading?.counted ? reading.counted.day - 1 : days.length - 1;
  const at = picked ?? restIndex;
  const dayToPick = (date: string) => (date === days[restIndex]?.date ? undefined : date);
  const day: SpendingDay | undefined = days[at];
  const currency = pace?.baseCurrency ?? null;
  const links = pace && day && spendingLinks(pace, day.date, chosen);

  const toRows = (name: 'figure' | 'only', search: TransactionsSearch) =>
    linkFrom(name, {to: '/transactions', search});

  const read = (
    <>
      {above &&
        (isRoomKnown ? (
          above(picked === null ? null : days[picked])
        ) : (
          <div className='flex min-h-link items-center font-text text-delta'>
            <WordBone className='w-24' />
          </div>
        ))}
      <SpendingFigure
        isLoading={!pace}
        day={day}
        currency={currency}
        longest={longestFigure(currency, [...days, ...unscopedDays])}
        picked={picked !== null}
        link={day?.known && links ? toRows('figure', links.through) : undefined}
        onReset={() => {
          pickedDay.reset();
          chart.current?.focus({preventScroll: true});
        }}
      />
      <SpendingDelta
        today={today}
        pace={pace}
        room={room}
        startedAccounts={startedAccounts}
        reading={reading}
        day={day}
        currency={currency ?? fallbackCurrency}
        names={names}
        against={against}
        noData={noData}
      />
      {pace && currency && days.length > 0 ? (
        <LineChart
          ref={chart}
          data-report-opener='chart'
          data-testid='spending-chart'
          points={days.map(linePoint)}
          roomFor={unscoped && unscopedDays.map(linePoint)}
          pageStep={7}
          at={at}
          isPicked={picked !== null}
          currency={currency}
          label='Spending up to and including the day'
          valueText={valueText(day, currency, against.name)}
          onPick={(index) =>
            pickedDay.read(index === null ? undefined : dayToPick(days[index].date))
          }
          onSettle={pickedDay.save}
          onOpen={() => {
            if (!day?.known || !links) return;
            const rows = {to: '/transactions', search: links.through} as const;
            leave({part, name: 'chart'}, rows, pickedDay.takeAlong());
          }}
        />
      ) : (
        <ChartRoom loadingIn={pace ? undefined : fallbackCurrency} />
      )}
      <div className='flex justify-between gap-x-4 gap-y-1 font-text @max-day-line:flex-col @max-day-line:items-start'>
        <div className='@container flex min-h-day-line w-full min-w-0 flex-1 items-center [--figure-beside:--spacing(5)]'>
          {!pace && <WordBone className='w-40 text-link' />}
          {links && currency && day?.known && day.only !== null && (
            <TextLink {...toRows('only', links.only)} data-testid='only-day-link'>
              <span>
                Only {dayLabel(day.date)},{' '}
                <LinkEnd icon={<ChevronRight aria-hidden />}>
                  <MoneyWords size='link'>{centsMoney(day.only, currency)}</MoneyWords>
                </LinkEnd>
              </span>
            </TextLink>
          )}
        </div>
        <div className='flex min-h-link shrink-0 items-center'>
          {!pace && (
            <span className='text-link'>
              <BoneOver>Day by day</BoneOver>
            </span>
          )}
          {day && currency && (
            <Button
              variant='text'
              data-report-opener='daily'
              onClick={(event) => {
                setOpener(event.currentTarget);
                setTableOpen(true);
              }}
            >
              Day by day
            </Button>
          )}
        </div>
      </div>
      {children}
      {pace && currency && (
        <DayByDay
          open={tableOpen}
          opener={opener}
          onClose={() => setTableOpen(false)}
          pace={pace}
          chosen={chosen}
          days={days}
          against={against.title}
          currency={currency}
          onOpen={(date, to, event) => {
            if (opensNewTab(event)) return;
            event.preventDefault();
            setTableOpen(false);
            leave({part, name: 'daily'}, {to: '/transactions', search: to}, {day: dayToPick(date)});
          }}
        />
      )}
    </>
  );
  return failed ? <HoldRoom room={[read]}>{failed}</HoldRoom> : read;
}

const linePoint = ({date, through, compared}: SpendingDay) => ({
  key: date,
  label: dayLabel(date),
  value: through,
  compared,
});

function valueText(day: SpendingDay | undefined, currency: string, against: string) {
  if (!day) return '';
  if (day.through === null) return `${longDayLabel(day.date)}, no data`;
  const compared =
    day.compared === null ? '' : `, ${against} ${centsMoney(day.compared, currency)}`;
  return `${longDayLabel(day.date)}, ${centsMoney(day.through, currency)} spent${compared}`;
}

function longestFigure(currency: string | null, days: SpendingDay[]): FigureText {
  return longestOf(
    days.flatMap(({through}) =>
      through === null || !currency ? [] : [smallCents(through / 100, currency)],
    ),
  );
}

function SpendingFigure({
  isLoading,
  day,
  currency,
  longest,
  picked,
  link,
  onReset,
}: {
  isLoading: boolean;
  day: SpendingDay | undefined;
  currency: string | null;
  longest: FigureText;
  picked: boolean;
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
  return (
    <div className='@container/reading'>
      <div
        className='flex min-h-reading items-center gap-x-reading-gap @max-reading/reading:flex-wrap'
        data-testid='spending-reading'
      >
        <div className='@container min-h-total min-w-0 flex-1 content-center [--figure-beside:--spacing(7)] @max-reading/reading:basis-full'>
          {link && day && currency ? (
            <Link
              {...link}
              aria-label={`Spending up to and including ${longDayLabel(day.date)}, ${centsMoney(day.through!, currency)}. Show these transactions`}
              data-testid='spending-figure'
              className='group hit-area inline-flex min-h-control max-w-full items-center gap-2.5 rounded-focus align-top focus-inside hit-side'
            >
              {total}
              <ChevronRight
                aria-hidden
                className='size-4.5 shrink-0 icon-stroke text-ink-quiet group-hover:text-action'
              />
            </Link>
          ) : (
            <span
              data-testid='spending-figure'
              className='inline-flex max-w-full items-center align-top'
            >
              {total}
            </span>
          )}
        </div>
        <Button
          variant='text'
          className={cn('ml-auto shrink-0', !picked && 'invisible')}
          onClick={onReset}
        >
          Reset
        </Button>
      </div>
    </div>
  );
}
