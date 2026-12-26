import {Link, useNavigate} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import {ArrowDownLeft, ArrowUpRight} from 'lucide-react';
import type {ReactNode, RefObject} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {Figure, FigureRoom} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {PeriodStepper} from '@/features/banking/components/period-stepper';
import type {NewAccounts} from '@/features/banking/components/spending-comparison';
import {SpendingNotes} from '@/features/banking/components/spending-notes';
import {SpendingReading} from '@/features/banking/components/spending-reading';
import {againstOf} from '@/features/banking/utils/against';
import {flowDrill} from '@/features/banking/utils/drill-links';
import {noData} from '@/features/banking/utils/no-data';
import type {ScopeNotes} from '@/features/banking/utils/scope-notes';
import {type ShownPeriod, comparisonOf, periodSearch} from '@/features/banking/utils/shown-period';
import {chosenAccounts, comparedCents, ninesOver} from '@/features/banking/utils/spending-days';
import type {Failure} from '@/hooks/use-held-failure';
import {type OpenerLink, useOpenerLinks} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {cn} from '@/utils/cn';
import {type FigureText, longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import {usePrefetchSpending} from '../api/use-home-reads';
import type {CountedDays, PeriodDays} from '../utils/counted-days';
import type {HomeSearch} from '../utils/home-search';

type SpendingPanelProps = {
  today: string;
  startDay: number;
  period: ShownPeriod;
  search: HomeSearch;
  pace: ScopedSpendingPace | undefined;
  shown: ScopedSpendingPace | undefined;
  firstDate: string | undefined;
  room: ScopedSpendingPace[];
  unscoped: ScopedSpendingPace | undefined;
  periodDays: PeriodDays | undefined;
  counted: CountedDays | undefined;
  pickedDay: PickedDay;
  chart: RefObject<HTMLDivElement | null>;
  isRoomKnown: boolean;
  reachable: ScopeNotes[];
  startedAccounts: NewAccounts;
  fallbackCurrency: string;
  failure: Failure | undefined;
  names: (id: string) => string;
};

export function SpendingPanel({
  today,
  startDay,
  period,
  search,
  pace,
  shown,
  firstDate,
  room,
  unscoped,
  periodDays,
  counted,
  pickedDay,
  chart,
  isRoomKnown,
  reachable,
  startedAccounts,
  fallbackCurrency,
  failure,
  names,
}: SpendingPanelProps) {
  const failed = pace ? undefined : failure;
  const navigate = useNavigate({from: '/'});
  const prefetch = usePrefetchSpending(today);
  const missing = pace && noData({...pace, through: pace.scope.through}, period);
  return (
    <section
      aria-label='Spending'
      data-opener-part='spending'
      data-testid='spending'
      className='@container'
    >
      <div className='flex min-h-context flex-wrap items-center justify-between gap-x-3'>
        <h2 className='font-text text-context text-ink wide:text-ink-soft'>Spending</h2>
        <div className='-mr-1.5 ml-auto flex items-center'>
          <PeriodStepper
            period={period}
            today={today}
            startDay={startDay}
            firstDate={firstDate}
            onPeriod={(next) =>
              void navigate({
                resetScroll: false,
                search: ({accounts}) => ({accounts, ...periodSearch(next)}),
              })
            }
            onAboutToOpen={({query}) => prefetch({accounts: search.accounts, period: query})}
          />
        </div>
      </div>
      <SpendingNotes
        part='spending'
        counted={failed ? undefined : shown}
        reachable={failed ? [] : reachable}
        chosen={search.accounts}
        names={names}
      />
      <SpendingReading
        key={JSON.stringify([search.accounts, period.query])}
        part='spending'
        today={today}
        pace={pace}
        unscoped={unscoped}
        room={room}
        startedAccounts={startedAccounts}
        fallbackCurrency={fallbackCurrency}
        names={names}
        chosen={search.accounts}
        pickedDay={pickedDay}
        chart={chart}
        isRoomKnown={isRoomKnown}
        against={againstOf(period, comparisonOf(undefined, period), {today, startDay})}
        failed={failed && <FailedLoad title="Couldn't load your spending" failure={failed} />}
        noData={missing?.title ?? `No data for ${period.name} yet`}
      >
        <Stats
          pace={pace}
          period={period}
          periodDays={periodDays}
          counted={counted}
          chosen={search.accounts}
          room={room}
          fallbackCurrency={fallbackCurrency}
        />
      </SpendingReading>
    </section>
  );
}

type StatProps = {
  label: string;
  widestLabel?: string;
  icon: ReactNode;
  value: string | null;
  longest: FigureText;
  widest: FigureText;
  link: OpenerLink | undefined;
};

const STAT =
  'flex h-full min-h-stat flex-col justify-end rounded-focus font-text @stat:flex-row @stat:items-center @stat:justify-start @stat:gap-x-3.5 @stat:[--figure-beside:--spacing(37)]';

function Stat({label, widestLabel = label, icon, value, longest, widest, link}: StatProps) {
  const content = (label: string, value: string | null, longest: FigureText) => (
    <>
      <span className='inline-flex items-center gap-1.5 text-control text-ink-quiet'>
        {icon}
        {label}
      </span>
      <Figure size='stat' longest={longest} className='mt-1.5 text-ink @stat:mt-0'>
        {value ?? <span className='invisible'>0</span>}
      </Figure>
    </>
  );
  return (
    <div>
      <HoldRoom
        room={[widest, {text: '0'}].map((figure) => (
          <span key={figure.text} className={STAT}>
            {content(widestLabel, figure.text, figure)}
          </span>
        ))}
      >
        {link && value !== null ? (
          <Link {...link} className={cn(STAT, 'hit-area focus-inside hit-side hover:text-action')}>
            {content(label, value, longest)}
          </Link>
        ) : (
          <span className={STAT}>{content(label, value, longest)}</span>
        )}
      </HoldRoom>
    </div>
  );
}

const LEFT_BY_THEN = 'Left over by then';

function leftLabel(counted: CountedDays | undefined, {isRunning}: ShownPeriod) {
  if (counted?.isPicked) return LEFT_BY_THEN;
  return isRunning ? 'Left over so far' : 'Left over';
}

const ends = (cents: number[]) => [Math.min(0, ...cents), Math.max(0, ...cents)];

function Stats({
  pace,
  period,
  periodDays,
  counted,
  chosen,
  room,
  fallbackCurrency,
}: {
  pace: ScopedSpendingPace | undefined;
  period: ShownPeriod;
  periodDays: PeriodDays | undefined;
  counted: CountedDays | undefined;
  chosen: string[] | undefined;
  room: ScopedSpendingPace[];
  fallbackCurrency: string;
}) {
  const linkFrom = useOpenerLinks('spending');
  const currency = pace?.baseCurrency;
  const known = currency ? counted : undefined;
  const flow = known &&
    pace && {
      ...flowDrill('INCOME', pace.start, known.through.date),
      ...chosenAccounts(pace, chosen),
    };
  const money = (cents: number | null | undefined) =>
    cents == null || !currency ? null : centsMoney(cents, currency);
  const income = periodDays?.income ?? [];
  const leftOver = income.map((cents, index) => cents - (periodDays!.days[index].through ?? 0));
  const flows = currency ? [...ends(income), ...ends(leftOver)] : [];
  const longest = longestOf(flows.map((cents) => ({text: money(cents)!})));
  const nines = ninesOver([...comparedCents(room), ...flows]);
  const widest = longestOf([longest, {text: centsMoney(-nines, currency ?? fallbackCurrency)}]);
  return (
    <FigureRoom
      as='pair'
      longest={widest}
      className='mt-1.5 border-b border-rule pt-1.75 pb-4.5'
      data-testid='spending-stats'
    >
      <Stat
        label='Income'
        widestLabel={LEFT_BY_THEN}
        icon={<ArrowDownLeft aria-hidden className='size-4 shrink-0 icon-stroke text-positive' />}
        value={money(known?.income)}
        longest={longest}
        widest={widest}
        link={flow ? linkFrom('income', {to: '/transactions', search: flow}) : undefined}
      />
      <Stat
        label={leftLabel(known, period)}
        widestLabel={LEFT_BY_THEN}
        icon={<ArrowUpRight aria-hidden className='size-4 shrink-0 icon-stroke' />}
        value={money(known?.leftOver)}
        longest={longest}
        widest={widest}
        link={
          flow
            ? linkFrom('left-over', {
                to: '/transactions',
                search: {...flow, cashFlows: ['INCOME', 'SPENDING']},
              })
            : undefined
        }
      />
    </FigureRoom>
  );
}
