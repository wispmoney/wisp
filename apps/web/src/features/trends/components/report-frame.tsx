import type {ScopedSpendingPace, SpendingComparison} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';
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
import {Comparison, DELTA, DeltaRoom} from '@/features/banking/components/spending-comparison';
import {missingDaysNotes} from '@/features/banking/utils/scope-notes';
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
const UNNAMED_MISSING = missingDaysNotes(
  [{bankAccountId: '', ...LONGEST_RUN}],
  () => 'Example current account',
);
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
    'accountNames' | 'names' | 'room' | 'unscoped' | 'startedAccounts'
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

export function ReportDelta({figures, children}: {figures: ReportFigures; children: ReactNode}) {
  const {today, period, choice, notes, fallbackCurrency, pace} = figures;
  const {accountNames, names, unscoped, startedAccounts} = notes;
  const room = unscoped ? [...notes.room, unscoped] : notes.room;
  const currency = pace?.baseCurrency ?? fallbackCurrency;
  const lastDay = period.end < today ? period.end : today;
  const shared = {today, room, names, currency};
  const balance = balanceAgainstOf(figures, lastDay);
  const missingDays = missingDaysNotes(pace?.scope.missingDays ?? [], names);
  const missingRooms = [
    missingDays,
    ...(choice.accounts ?? [...accountNames.keys()]).map((bankAccountId) =>
      missingDaysNotes([{bankAccountId, ...LONGEST_RUN}], names),
    ),
  ].filter(Boolean);
  const uncomparedRooms: Uncompared[] = [
    ...missingRateRooms(figures).map((missingRate) => ({missingRate})),
    ...missingRooms.map((missingDays) => ({missingDays})),
  ];
  return (
    <HoldRoom
      room={[
        <DeltaRoom key='flow' {...shared} {...{startedAccounts}} against={flowAgainst(figures)} />,
        <DeltaRoom key='balance' {...shared} startedAccounts={[]} against={balance} />,
        <div
          key='failed'
          className='flex flex-wrap items-center justify-between gap-x-4 wide:justify-start'
        >
          <p className={DELTA}>Not compared with {balance.choiceRoom?.(LONGEST_DAY)}</p>
          <FailedLineRoom title={EARLIER_FAILED} />
        </div>,
        ...uncomparedRooms.map((uncompared, i) => (
          <div key={`balance-${i}`} className={DELTA}>
            <Comparison
              {...{uncompared, currency, names}}
              compared={null}
              through={null}
              newAccounts={[]}
              against={{...balance, choice: balance.choiceRoom?.(LONGEST_DAY)}}
            />
          </div>
        )),
        ...[UNNAMED_MISSING, ...missingRooms].map((missing, i) => (
          <p key={`ended-${i}`} className={DELTA}>
            <UnfinishedNote text={comparedOnceEnded(period)} missing={missing} />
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
  children,
  ...data
}: {
  figures: ReportFigures;
  failure?: Failure;
  failedTitle?: string;
  children: ReactNode;
  'data-testid': string;
}) {
  return (
    <ReportDelta figures={figures}>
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

export function UnfinishedNote({text, missing}: {text: string; missing: string}) {
  return (
    <>
      <span>{text}</span> {missing && <span className='basis-full'>{missing}</span>}
    </>
  );
}

export function ReadingLabel({children, note}: {children: string; note?: ReactNode}) {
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
  children: ReactNode;
};

export function BreakdownPlace({columns, label, isTogether, count, children}: BreakdownPlaceProps) {
  const wide = useWide();
  const [counts] = useState([count]);
  if (!wide)
    return isTogether ? (
      <LoadingTogether label='Loading the rest of Trends' counts={counts} />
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
      aria-label={name}
      data-opener-part={BREAKDOWN}
      className='wide:flex wide:max-h-side-height wide:flex-col short:max-h-none'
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
