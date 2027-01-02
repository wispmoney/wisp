import type {ScopedSpendingPace, SpendingComparison} from '@wisp/contracts';
import {type ReactNode, type Ref, useState} from 'react';
import {createPortal} from 'react-dom';

import type {EmptyWords} from '@/components/core/empty-text';
import {FailedLineRoom, FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {SideColumn} from '@/components/core/page-columns';
import {ScrollArea} from '@/components/core/scroll-area';
import {SectionHeading} from '@/components/core/section-heading';
import {useWide} from '@/components/core/use-wide';
import {LoadingTogether} from '@/components/shared/list-section';
import {OutlinePlace} from '@/components/shared/outline';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import type {useSpendingNotes} from '@/features/banking/api/use-spending-notes';
import {CoverNote} from '@/features/banking/components/cover-note';
import {
  type AccountStarts,
  Comparison,
  DELTA,
  DeltaRoom,
} from '@/features/banking/components/spending-comparison';
import {startedIn} from '@/features/banking/utils/balance-starts';
import {type MissingRuns, joinedInside} from '@/features/banking/utils/scope-notes';
import type {Calendar, ShownPeriod} from '@/features/banking/utils/shown-period';
import type {Uncompared} from '@/features/banking/utils/uncompared';
import type {Failure} from '@/hooks/use-held-failure';
import {type PickedDay, usePickedDay} from '@/hooks/use-picked-day';
import {cn} from '@/utils/cn';

import type {TrendsSearch} from '../types/trends-search';
import {missingRateRooms} from '../utils/missing-rate-rooms';
import {balanceAgainstOf, comparedOnceEnded, flowAgainst} from './report-against';
import {PART as BREAKDOWN} from './report-rows';
import {NoteBesideLabel} from './uncounted-note';

export const PART = 'report';

const LONGEST_DAY = '28 Sep 2025';
const LONGEST_RUN = {from: '2025-09-28', to: '2026-09-28'};
const UNNAMED_RUN = [{bankAccountId: '', ...LONGEST_RUN}];
const LONGEST_LABEL = 'Left over so far, to 28 Sep';

export type ReportFigures = {
  today: string;
  calendar: Calendar;
  period: ShownPeriod;
  choice: ReportChoice;
  round: string;
  pace: ScopedSpendingPace | undefined;
  notes: Pick<
    ReturnType<typeof useSpendingNotes>,
    | 'accountNames'
    | 'names'
    | 'room'
    | 'missingRooms'
    | 'unscoped'
    | 'startedAccounts'
    | 'startedBalances'
    | 'startedLately'
  >;
  fallbackCurrency: string;
  currencies: ReadonlyMap<string, string>;
  isRoomKnown: boolean;
  isTogether: boolean;
  isPeriodKnown: boolean;
  failure: Failure | undefined;
  nothing: EmptyWords | undefined;
  compare: TrendsSearch['compare'];
  onCompare: (value: SpendingComparison) => void;
};

export type ReadingProps = ReportFigures & {pickedDay: PickedDay};

export function PickedDayKeeper({
  openDay,
  children,
}: {
  openDay: string | undefined;
  children: (pickedDay: PickedDay) => ReactNode;
}) {
  return children(usePickedDay(openDay));
}

type DeltaFigures = Pick<
  ReportFigures,
  | 'today'
  | 'calendar'
  | 'period'
  | 'choice'
  | 'pace'
  | 'notes'
  | 'fallbackCurrency'
  | 'currencies'
  | 'compare'
  | 'onCompare'
>;

export function ReportDelta({
  figures,
  listed,
  children,
}: {
  figures: DeltaFigures;
  listed?: Uncompared;
  children: ReactNode;
}) {
  const {today, period, choice, notes, fallbackCurrency, pace} = figures;
  const {accountNames, names, unscoped, startedAccounts, missingRooms} = notes;
  const {startedBalances, startedLately} = notes;
  const room = unscoped ? [...notes.room, unscoped] : notes.room;
  const currency = pace?.baseCurrency ?? fallbackCurrency;
  const lastDay = period.end < today ? period.end : today;
  const shared = {today, room, missingRooms, names, currency};
  const balance = balanceAgainstOf(figures, lastDay);
  const startedBefore = startedIn(startedBalances, {start: period.start, end: lastDay});
  const missingDays = pace?.scope.missingDays ?? [];
  const joined = room.flatMap(({scope}) => joinedInside(scope));
  const longestRuns = (choice.accounts ?? [...accountNames.keys()]).map((bankAccountId) => [
    {bankAccountId, ...LONGEST_RUN},
  ]);
  const uncomparedRooms: Uncompared[] = [
    ...missingRateRooms(figures).map((missingRate) => ({missingRate})),
    ...(missingDays.length > 0 ? [{missingDays}] : []),
    ...(listed ? [listed] : []),
    ...longestRuns.map((missingDays) => ({missingDays, newAccounts: startedBefore})),
  ];
  return (
    <HoldRoom
      room={[
        <DeltaRoom key='flow' {...shared} {...{startedAccounts}} against={flowAgainst(figures)} />,
        ...[startedBefore, startedLately].flatMap((startedAccounts, i) => [
          <DeltaRoom
            key={`balance-${i}`}
            {...shared}
            {...{startedAccounts}}
            room={[]}
            against={balance}
            isBalance
          />,
          <div
            key={`failed-${i}`}
            className='flex flex-wrap items-center justify-between gap-x-4 wide:justify-start'
          >
            <p className={DELTA}>
              <Comparison
                isBalance
                uncompared='failed'
                {...{currency, names}}
                compared={null}
                through={null}
                newAccounts={startedAccounts}
                against={{...balance, choice: balance.choiceRoom?.(LONGEST_DAY)}}
              />
            </p>
            <FailedLineRoom title={EARLIER_FAILED} />
          </div>,
        ]),
        ...uncomparedRooms.map((uncompared, i) => (
          <div key={`uncompared-${i}`} className={DELTA}>
            <Comparison
              isBalance
              {...{uncompared, currency, names}}
              compared={null}
              through={null}
              newAccounts={startedBefore}
              against={{...balance, choice: balance.choiceRoom?.(LONGEST_DAY)}}
            />
          </div>
        )),
        <p key='ended' className={DELTA}>
          <UnfinishedNote
            text={comparedOnceEnded(period)}
            missingDays={UNNAMED_RUN}
            names={() => 'Example current account'}
          />
        </p>,
        ...[missingDays, ...missingRooms, ...longestRuns]
          .flatMap((missingDays) => [{missingDays}, {missingDays, newAccounts: joined}])
          .map((covered, i) => (
            <p key={`ended-${i}`} className={DELTA}>
              <UnfinishedNote text={comparedOnceEnded(period)} {...covered} names={names} />
            </p>
          )),
      ]}
    >
      {children}
    </HoldRoom>
  );
}

const EARLIER_FAILED = "Couldn't load the earlier amounts";

export function EarlierDelta({
  figures,
  failure,
  failedTitle = EARLIER_FAILED,
  listed,
  children,
  ...data
}: {
  figures: ReportFigures;
  failure?: Failure;
  failedTitle?: string;
  listed?: Uncompared;
  children: ReactNode;
  'data-testid': string;
}) {
  return (
    <ReportDelta figures={figures} listed={listed}>
      <div className='flex flex-wrap items-center justify-between gap-x-4 wide:justify-start'>
        <p {...data} className={cn(DELTA, !failure && 'grow')}>
          {children}
        </p>
        {failure && (
          <FailedLoad
            size='line'
            isInRow
            className='-mt-1 wide:-mt-2'
            title={failedTitle}
            failure={failure}
          />
        )}
      </div>
    </ReportDelta>
  );
}

export function UnfinishedNote({
  text,
  missingDays,
  newAccounts = [],
  names,
}: {
  text: string;
  missingDays: MissingRuns;
  newAccounts?: AccountStarts;
  names: (id: string) => string;
}) {
  return (
    <>
      <span>{text}</span>{' '}
      {missingDays.length + newAccounts.length > 0 && (
        <span className='basis-full wrap-anywhere'>
          <CoverNote {...{missingDays, newAccounts, names}} />
        </span>
      )}
    </>
  );
}

export function ReadingLabel({children, note}: {children: ReactNode; note?: ReactNode}) {
  const wide = useWide();
  return (
    <div className='flex justify-between gap-x-4 font-text text-delta text-ink-quiet'>
      <p className='flex min-h-link items-center'>
        <HoldRoom as='text' room={[LONGEST_LABEL]}>
          {children}
        </HoldRoom>
      </p>
      {wide && <NoteBesideLabel>{note}</NoteBesideLabel>}
    </div>
  );
}

type BreakdownPlaceProps = {
  columns: HTMLElement | null;
  label?: string;
  isTogether: boolean;
  count: number;
  aboveRows?: ReactNode;
  marked?: boolean;
  children: ReactNode;
};

export function BreakdownPlace({
  columns,
  label,
  isTogether,
  count,
  aboveRows,
  marked,
  children,
}: BreakdownPlaceProps) {
  const wide = useWide();
  const [counts] = useState([count]);
  if (!wide)
    return isTogether ? (
      <LoadingTogether
        label='Loading the rest of Trends'
        counts={counts}
        aboveRows={aboveRows}
        marked={marked}
      />
    ) : (
      children
    );
  return (
    columns &&
    createPortal(
      <SideColumn label={label}>
        <OutlinePlace>{children}</OutlinePlace>
      </SideColumn>,
      columns,
    )
  );
}

type BreakdownSectionProps = {
  ref?: Ref<HTMLElement>;
  name: string;
  title?: ReactNode;
  tabs?: ReactNode;
  scrollsAs: string;
  scrollLabel?: string;
  isBusy?: boolean;
  note?: ReactNode;
  children: ReactNode;
};

export function BreakdownSection({
  ref,
  name,
  title = name,
  tabs,
  scrollsAs,
  scrollLabel = name,
  isBusy = false,
  note,
  children,
}: BreakdownSectionProps) {
  const wide = useWide();
  const rows = <div aria-busy={isBusy || undefined}>{children}</div>;
  return (
    <section
      ref={ref}
      aria-label={name}
      data-opener-part={BREAKDOWN}
      className='scroll-mt-(--group-top) wide:flex wide:max-h-side-height wide:flex-col short:max-h-none'
    >
      <SectionHeading title={title} />
      {tabs}
      {wide ? (
        <ScrollArea
          key={scrollsAs}
          isBesidePage
          label={scrollLabel}
          data-side-scroller=''
          className='-mx-3 min-h-0 flex-1'
          viewportClassName='px-3 pb-3'
        >
          {rows}
        </ScrollArea>
      ) : (
        <>
          {rows}
          {note}
        </>
      )}
    </section>
  );
}
