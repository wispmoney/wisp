import type {ScopedSpendingPace, SpendingComparison} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';
import {createPortal} from 'react-dom';

import {TextLink} from '@/components/core/button';
import {FailedLineRoom, FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {SideColumn} from '@/components/core/page-columns';
import {ScrollArea} from '@/components/core/scroll-area';
import {SectionHeading} from '@/components/core/section-heading';
import {useWide} from '@/components/core/use-wide';
import {LoadingTogether} from '@/components/shared/list-section';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import type {useSpendingNotes} from '@/features/banking/api/use-spending-notes';
import {DELTA, DeltaRoom} from '@/features/banking/components/spending-comparison';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {missingDaysNotes} from '@/features/banking/utils/scope-notes';
import type {Calendar, ShownPeriod} from '@/features/banking/utils/shown-period';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import type {Failure} from '@/hooks/use-held-failure';
import {useOpenerLinks} from '@/hooks/use-opener';
import {type PickedDay, usePickedDay} from '@/hooks/use-picked-day';
import {cn} from '@/utils/cn';

import type {TrendsSearch} from '../types/trends-search';
import {balanceAgainstOf, comparedOnceEnded, flowAgainst} from './report-against';
import {PART as BREAKDOWN} from './report-rows';

export const PART = 'report';

const LONGEST_DAY = '28 Sep 2025';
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
    'names' | 'room' | 'unscoped' | 'startedAccounts'
  >;
  fallbackCurrency: string;
  isRoomKnown: boolean;
  isTogether: boolean;
  failure: Failure | undefined;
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
  const {today, period, notes, fallbackCurrency, pace} = figures;
  const {names, room, startedAccounts} = notes;
  const currency = pace?.baseCurrency ?? fallbackCurrency;
  const lastDay = period.end < today ? period.end : today;
  const shared = {today, room, names, currency};
  return (
    <HoldRoom
      room={[
        <DeltaRoom key='flow' {...shared} {...{startedAccounts}} against={flowAgainst(figures)} />,
        <DeltaRoom
          key='balance'
          {...shared}
          startedAccounts={[]}
          against={balanceAgainstOf(figures, lastDay)}
        />,
        <div
          key='failed'
          className='flex flex-wrap items-center justify-between gap-x-4 wide:justify-start'
        >
          <p className={DELTA}>
            Not compared with {balanceAgainstOf(figures, lastDay).choiceRoom?.(LONGEST_DAY)}
          </p>
          <FailedLineRoom title={EARLIER_FAILED} />
        </div>,
        <p key='ended' className={DELTA}>
          <UnfinishedNote
            text={comparedOnceEnded(period)}
            missing={missingDaysNotes(pace?.scope.missingDays ?? [], names)}
          />
        </p>,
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
  children,
  ...data
}: {
  figures: ReportFigures;
  failure: Failure | undefined;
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
            title={EARLIER_FAILED}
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

export function ReadingLabel({
  children,
  pace,
  accounts,
  countsPayments = true,
}: {
  children: string;
  pace: ScopedSpendingPace | undefined;
  accounts: string[] | undefined;
  countsPayments?: boolean;
}) {
  const linkFrom = useOpenerLinks(PART);
  const through = pace?.scope.through;
  const missing = pace?.excluded.missingBaseAmount ?? 0;
  const words =
    missing === 1
      ? '1 transaction not counted yet'
      : `${missing.toLocaleString()} transactions not counted yet`;
  return (
    <div className='@container font-text text-delta text-ink-quiet'>
      <div className='flex justify-between gap-x-4 @max-notice:flex-col'>
        <div className='flex min-h-link items-center'>
          <p>
            <HoldRoom as='text' room={[LONGEST_LABEL]}>
              {children}
            </HoldRoom>
          </p>
        </div>
        {pace && through && missing > 0 && (
          <div className={cn('flex min-h-link items-center', !countsPayments && 'invisible')}>
            <TextLink
              look='quiet'
              {...linkFrom('missing', {
                to: '/transactions',
                search: {
                  ...periodDrill(pace.start, through),
                  ...chosenAccounts(pace, accounts),
                  baseAmount: 'MISSING',
                },
              })}
            >
              {words}
            </TextLink>
          </div>
        )}
      </div>
    </div>
  );
}

type BreakdownPlaceProps = {
  columns: HTMLElement | null;
  label: string;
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
  return columns && createPortal(<SideColumn label={label}>{children}</SideColumn>, columns);
}

type BreakdownSectionProps = {
  name: string;
  title?: ReactNode;
  tabs?: ReactNode;
  scrollsAs: string;
  scrollLabel?: string;
  isBusy?: boolean;
  children: ReactNode;
};

export function BreakdownSection({
  name,
  title = name,
  tabs,
  scrollsAs,
  scrollLabel = name,
  isBusy = false,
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
        rows
      )}
    </section>
  );
}
