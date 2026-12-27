import type {ScopedSpendingPace, SpendingComparison} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';
import {createPortal} from 'react-dom';

import {TextLink} from '@/components/core/button';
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
import type {Calendar, ShownPeriod} from '@/features/banking/utils/shown-period';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import type {Failure} from '@/hooks/use-held-failure';
import {useOpenerLinks} from '@/hooks/use-opener';
import {type PickedDay, usePickedDay} from '@/hooks/use-picked-day';

import type {TrendsSearch} from '../types/trends-search';
import {balanceAgainstOf, comparedOnceEnded, flowAgainst} from './report-against';
import {PART as BREAKDOWN} from './report-rows';

export const PART = 'report';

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
        <p key='ended' className={DELTA}>
          {comparedOnceEnded(period)}
        </p>,
      ]}
    >
      {children}
    </HoldRoom>
  );
}

export function ReadingLabel({
  children,
  pace,
  accounts,
}: {
  children: string;
  pace?: ScopedSpendingPace;
  accounts: string[] | undefined;
}) {
  const linkFrom = useOpenerLinks(PART);
  const through = pace?.scope.through;
  const missing = pace?.excluded.missingBaseAmount ?? 0;
  return (
    <div className='flex min-h-link flex-wrap items-center justify-between gap-x-4 font-text text-delta text-ink-quiet'>
      <p>{children}</p>
      {pace && through && missing > 0 && (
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
          {missing === 1
            ? '1 transaction not counted yet'
            : `${missing.toLocaleString()} transactions not counted yet`}
        </TextLink>
      )}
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
