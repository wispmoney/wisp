import {Link} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import {ArrowDownLeft, ArrowUpRight} from 'lucide-react';
import type {ReactNode} from 'react';

import type {EmptyWords} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {BoneOver, WordBone} from '@/components/core/line-bone';
import {TitleLine} from '@/components/core/title-line';
import {ClosingRoom} from '@/components/shared/closing-room';
import {PeriodStepper} from '@/features/banking/components/period-stepper';
import type {AccountStarts} from '@/features/banking/components/spending-comparison';
import {SpendingNotes} from '@/features/banking/components/spending-notes';
import {SpendingReading} from '@/features/banking/components/spending-reading';
import {againstOf} from '@/features/banking/utils/against';
import {flowDrill} from '@/features/banking/utils/drill-links';
import type {MissingRuns} from '@/features/banking/utils/scope-notes';
import type {ScopeNotes} from '@/features/banking/utils/scope-notes';
import {type ShownPeriod, comparisonOf, periodSearch} from '@/features/banking/utils/shown-period';
import {chosenAccounts, comparedCents, ninesOver} from '@/features/banking/utils/spending-days';
import {useChangePage} from '@/hooks/use-change-page';
import type {Failure} from '@/hooks/use-held-failure';
import {type OpenerLink, useOpenerLinks} from '@/hooks/use-opener';
import type {PickedDay} from '@/hooks/use-picked-day';
import {cn} from '@/utils/cn';
import {type FigureText, longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import {usePrefetchSpending} from '../api/use-home-reads';
import {type CountedDays, type PeriodDays, countedDays} from '../utils/counted-days';
import type {HomeSearch} from '../utils/home-search';
import type {RoomKey} from '../utils/section-counts';
import {RememberedRoom} from './remembered-room';
import {LEFT_BY_THEN, STAT, StatLabel, StatPair, StatParts, StatRoom} from './stat-parts';

type SpendingPanelProps = {
  today: string;
  startDay: number;
  period: ShownPeriod;
  search: HomeSearch;
  pace: ScopedSpendingPace | undefined;
  shown: ScopedSpendingPace | undefined;
  firstDate: string | undefined;
  nothing?: EmptyWords;
  remembersAs: {notes: RoomKey; delta: RoomKey};
  rooms: {notes?: number; delta?: number};
  room: ScopedSpendingPace[];
  missingRooms: MissingRuns[];
  unscoped: ScopedSpendingPace | undefined;
  periodDays: PeriodDays | undefined;
  pickedDay: PickedDay;
  isRoomKnown: boolean;
  recalculating?: boolean;
  reachable: ScopeNotes[];
  startedAccounts: AccountStarts;
  fallbackCurrency: string;
  failure: Failure | undefined;
  names: (id: string) => string;
  lastMonth?: ReactNode;
};

export function SpendingPanel({
  today,
  startDay,
  period,
  search,
  pace,
  shown,
  firstDate,
  nothing,
  remembersAs,
  rooms,
  room,
  missingRooms,
  unscoped,
  periodDays,
  pickedDay,
  isRoomKnown,
  recalculating = false,
  reachable,
  startedAccounts,
  fallbackCurrency,
  failure,
  names,
  lastMonth,
}: SpendingPanelProps) {
  const failed = pace ? undefined : failure;
  const hasNoneAtAll = nothing !== undefined && !nothing.step;
  const isRemembered = isRoomKnown && pace !== undefined && firstDate !== undefined;
  const changePage = useChangePage<'/'>();
  const prefetch = usePrefetchSpending(today);
  return (
    <section
      aria-label='Spending'
      data-opener-part='spending'
      data-testid='spending'
      className='@container'
    >
      <div data-stands className='flex min-h-context items-center'>
        <TitleLine
          tools={
            <div className='-mr-1.5'>
              <PeriodStepper
                period={period}
                today={today}
                startDay={startDay}
                firstDate={firstDate}
                onPeriod={(next) =>
                  void changePage({
                    resetScroll: false,
                    search: ({accounts}) => ({accounts, ...periodSearch(next)}),
                  })
                }
                onAboutToOpen={({query}) => prefetch({accounts: search.accounts, period: query})}
              />
            </div>
          }
        >
          <h2 className='font-text text-context text-ink wide:text-ink-soft'>Spending</h2>
        </TitleLine>
      </div>
      <RememberedRoom as={remembersAs.notes} isRemembered={isRemembered} height={rooms.notes}>
        <SpendingNotes
          part='spending'
          counted={failed || hasNoneAtAll ? undefined : shown}
          reachable={failed || hasNoneAtAll ? [] : reachable}
          chosen={search.accounts}
          names={names}
        />
      </RememberedRoom>
      <ClosingRoom isClosed={nothing !== undefined} isLoading={!pace && !nothing && !failed}>
        <SpendingReading
          nothing={nothing}
          key={JSON.stringify([search.accounts, period.query])}
          part='spending'
          period={period}
          today={today}
          pace={pace}
          unscoped={unscoped}
          room={room}
          missingRooms={missingRooms}
          startedAccounts={startedAccounts}
          fallbackCurrency={fallbackCurrency}
          names={names}
          chosen={search.accounts}
          pickedDay={pickedDay}
          isRoomKnown={isRoomKnown || recalculating}
          areDatesKnown={recalculating}
          deltaRoom={(delta) => (
            <RememberedRoom as={remembersAs.delta} isRemembered={isRemembered} height={rooms.delta}>
              {delta}
            </RememberedRoom>
          )}
          against={againstOf(period, comparisonOf(undefined, period), {today, startDay})}
          failed={failed && <FailedLoad title="Couldn't load your spending" failure={failed} />}
        >
          {(day) => (
            <>
              <Stats
                pace={pace}
                period={period}
                periodDays={periodDays}
                counted={(periodDays && countedDays(periodDays, day?.date)) ?? undefined}
                chosen={search.accounts}
                room={room}
                fallbackCurrency={fallbackCurrency}
                isRoomKnown={isRoomKnown || recalculating}
              />
              <RememberedRoom
                as='lastMonthRoom'
                isRemembered={isRemembered && search.accounts === undefined}
              >
                {lastMonth}
              </RememberedRoom>
            </>
          )}
        </SpendingReading>
      </ClosingRoom>
    </section>
  );
}

type StatProps = {
  label: string;
  icon: ReactNode;
  value: string | null;
  isLoading: boolean;
  isLabelKnown: boolean;
  longest: FigureText;
  widest: FigureText;
  link: OpenerLink | undefined;
};

function Stat({label, icon, value, isLoading, isLabelKnown, longest, widest, link}: StatProps) {
  const isNothing = !isLoading && value === null;
  const empty = isLoading ? <WordBone className='w-[4em]' /> : <span className='invisible'>0</span>;
  const content = (label: ReactNode) => (
    <StatParts label={label} longest={longest}>
      {value ?? empty}
    </StatParts>
  );
  return (
    <StatRoom icon={icon} widest={widest} isHidden={isNothing}>
      {link && value !== null ? (
        <Link {...link} className={cn(STAT, 'hit-area focus-inside hit-side hover:text-action')}>
          {content(<StatLabel icon={icon}>{label}</StatLabel>)}
        </Link>
      ) : (
        <span className={STAT}>
          {content(
            isLabelKnown ? (
              <StatLabel icon={icon}>{label}</StatLabel>
            ) : (
              <BoneOver>
                <StatLabel icon={icon}>{label}</StatLabel>
              </BoneOver>
            ),
          )}
        </span>
      )}
    </StatRoom>
  );
}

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
  isRoomKnown,
}: {
  pace: ScopedSpendingPace | undefined;
  period: ShownPeriod;
  periodDays: PeriodDays | undefined;
  counted: CountedDays | undefined;
  chosen: string[] | undefined;
  room: ScopedSpendingPace[];
  fallbackCurrency: string;
  isRoomKnown: boolean;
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
  const leftOver = (periodDays?.days ?? []).flatMap(({day, through}) =>
    income.slice(day - 1, day).map((cents) => cents - (through ?? 0)),
  );
  const flows = currency ? [...ends(income), ...ends(leftOver)] : [];
  const longest = longestOf(flows.map((cents) => ({text: money(cents)!})));
  const nines = ninesOver([...comparedCents(room), ...flows]);
  const widest = longestOf([longest, {text: centsMoney(-nines, currency ?? fallbackCurrency)}]);
  const loading = {isLoading: !pace, isLabelKnown: isRoomKnown};
  return (
    <StatPair longest={widest} data-testid='spending-stats'>
      <Stat
        {...loading}
        label='Income'
        icon={<ArrowDownLeft aria-hidden className='size-4 shrink-0 icon-stroke text-positive' />}
        value={money(known?.income)}
        longest={longest}
        widest={widest}
        link={flow ? linkFrom('income', {to: '/transactions', search: flow}) : undefined}
      />
      <Stat
        {...loading}
        label={leftLabel(known, period)}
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
    </StatPair>
  );
}
