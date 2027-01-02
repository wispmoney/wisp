import {type ReactNode, type Ref, useEffect, useRef, useState} from 'react';

import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {SidePlace} from '@/components/core/side-place';
import {heightOf, useMeasured} from '@/components/core/use-measured';
import {useWide} from '@/components/core/use-wide';
import {usePageContent} from '@/components/shared/page-status';
import {useIsOutline} from '@/components/shared/use-outline';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useSpendingNotes} from '@/features/banking/api/use-spending-notes';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {wordsOf} from '@/features/banking/components/empty-period-words';
import {SpendingNotes} from '@/features/banking/components/spending-notes';
import {SpendingReading} from '@/features/banking/components/spending-reading';
import {emptyPeriod} from '@/features/banking/utils/empty-period';
import {arrivalOf} from '@/features/banking/utils/first-fetch';
import {reportLineRoom} from '@/features/banking/utils/line-room';
import {noTotal} from '@/features/banking/utils/missing-rates';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {
  type Calendar,
  type ShownPeriod,
  nameUntil,
  periodSearch,
} from '@/features/banking/utils/shown-period';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useIsInTime} from '@/hooks/use-is-in-time';
import {type KeptRoom, useSettledRoom} from '@/hooks/use-kept-room';
import {dayLabel} from '@/utils/day-labels';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {useCategories} from '../api/report-reads';
import {useFiguresAccepted} from '../api/use-figures-accepted';
import {useIsEarlierBalanceIn} from '../hooks/use-is-earlier-balance-in';
import {useWaitsForNotes} from '../hooks/use-waits-for-notes';
import type {TrendsSearch} from '../types/trends-search';
import {currenciesOf, missingRateRooms} from '../utils/missing-rate-rooms';
import {rememberDeltaRoom, rememberTrendsRows, trendsRows} from '../utils/remembered-rows';
import {AccountBalances} from './account-balances';
import {BalanceReading} from './balance-reading';
import {FlowReading} from './flow-reading';
import {InAndOut, LeftOverRoom} from './in-and-out';
import {IncomeSources} from './income-sources';
import {flowAgainst} from './report-against';
import {
  BreakdownPlace,
  PART,
  PickedDayKeeper,
  ReadingLabel,
  type ReadingProps,
  ReportDelta,
  type ReportFigures,
} from './report-frame';
import {SpendingBreakdown} from './spending-breakdown';
import {UncountedNote} from './uncounted-note';

type BreakdownProps = {figures: ReportFigures; columns: HTMLElement | null; room: KeptRoom};

const VIEWS: Record<
  NonNullable<TrendsSearch['view']> | 'spending',
  {
    region: string;
    appears?: string;
    reading: (figures: ReadingProps) => ReactNode;
    breakdown?: (props: BreakdownProps) => ReactNode;
  }
> = {
  spending: {
    region: 'Spent',
    reading: (figures) => <PeriodSpending {...figures} />,
  },
  income: {
    region: 'Income',
    appears: 'Your income appears',
    reading: (figures) => <FlowReading key='income' flow='income' {...figures} />,
    breakdown: (props) => <IncomeSources {...props} />,
  },
  'left-over': {
    region: 'Left over',
    appears: 'What is left over appears',
    reading: (figures) => <FlowReading key='left-over' flow='left-over' {...figures} />,
    breakdown: (props) => <InAndOut {...props} />,
  },
  balance: {
    region: 'Balance',
    appears: 'Your balance appears',
    reading: (figures) => <BalanceReading {...figures} />,
    breakdown: (props) => <AccountBalances {...props} />,
  },
};

type PeriodReportProps = {
  columns: HTMLElement | null;
  room: KeptRoom;
  calendar: Calendar;
  period: ShownPeriod;
  choice: ReportChoice;
  search: TrendsSearch;
  categories: ReturnType<typeof useCategories>;
  onChange: (next: Partial<TrendsSearch>) => void;
  merchantRef: Ref<HTMLDivElement>;
};

export function PeriodReport({
  columns,
  room,
  calendar,
  period,
  choice,
  search,
  categories,
  onChange,
  merchantRef,
}: PeriodReportProps) {
  const {today} = calendar;
  const wide = useWide();
  const isOutline = useIsOutline();
  const isMerchantOpen = !search.view && search.merchant !== undefined;
  const {accounts} = choice;
  const {region, appears, reading: readingOf, breakdown} = VIEWS[search.view ?? 'spending'];
  const round = JSON.stringify([choice, today]);
  const [remembered] = useState(trendsRows);

  const reporting = useReportingCurrency();
  const accepted = useFiguresAccepted();
  const connections = useGetAllBankConnections();
  const arrival = arrivalOf(connections.bankConnections);
  const isVisitInTime = useIsInTime('visit');
  const reading = useSpendingReading(today, choice);
  const all = useSpendingReading(today, {...choice, accounts: undefined});
  const {coverage, pace, shown, hasNotes, isRoomKnown, areAnswersIn, ...answered} =
    useSpendingNotes({
      today,
      scope: choice,
      periodEnd: period.end,
      reading,
      all,
      isCurrencyKnown: reportingCurrencyKnown(reporting),
      isAccepted: ({lastCoveredDay, baseCurrency}) =>
        accepted({hasData: lastCoveredDay !== null, currency: baseCurrency}),
      hadNotes: remembered.hasNotes > 0,
      areNamesRead: connections.fetchStatus !== 'fetching',
      isInTime: isVisitInTime,
    });
  useEffect(() => {
    if (hasNotes !== undefined) rememberTrendsRows({hasNotes: Number(hasNotes)});
  }, [hasNotes]);

  const {data: spending} = categories;
  const totalFailure = useHeldFailure(reading, {
    scope: round,
    section: {missing: !pace, reads: [reporting, all, coverage]},
  });
  const categoriesFailure = useHeldFailure(categories.read, {
    scope: round,
    section: {missing: !spending, reads: [reporting]},
  });
  usePageContent(pace !== undefined && spending !== undefined);

  const hasSeveral = (accounts?.length ?? answered.accountNames.size) !== 1;
  const isEarlierBalanceIn = useIsEarlierBalanceIn(
    {today, choice, period, compare: search.compare, calendar},
    search.view === 'balance' && hasSeveral,
  );
  const failure = pace ? undefined : totalFailure;
  const {isTogether, reachable, currencies, fallbackCurrency, ...fixed} = useWaitsForNotes({
    round,
    isRoomKnown,
    hasRoom: answered.hasRoom,
    hasTotal: reading.pace !== undefined,
    hasFigures: pace !== undefined,
    hasFailed: failure !== undefined,
    areAnswersIn: areAnswersIn && isEarlierBalanceIn,
    total: pace,
    accountNames: answered.accountNames,
    basis: {
      reachable: answered.reachable,
      missingRooms: answered.missingRooms,
      startedAccounts: answered.startedAccounts,
      startedBalances: answered.startedBalances,
      startedLately: answered.startedLately,
      unscoped: answered.unscoped,
      currencies: currenciesOf(connections.bankConnections),
      fallbackCurrency: reading.data?.baseCurrency ?? reporting.data?.currency ?? 'EUR',
    },
  });
  const notes = {room: answered.room, ...fixed};
  const read = spending ?? pace;
  const isKnown = spending ? spending.through !== null : pace?.spending !== null;
  const notCovered = read
    ? emptyPeriod({...read, isKnown}, period, calendar, {arrival, appears})
    : null;
  const isPeriodKnown = !isTogether || (read !== undefined && notCovered === null);
  const empty = isTogether ? null : notCovered;
  const nothing =
    empty &&
    wordsOf(empty, ({name, query}) => {
      const next = {...periodSearch(query), day: undefined};
      return (
        <TextLink
          to='/trends'
          search={{...search, ...next}}
          onClick={(event) => {
            if (opensNewTab(event)) return;
            event.preventDefault();
            onChange(next);
          }}
        >
          Show {name}
        </TextLink>
      );
    });
  const mayHaveNotes = !isTogether && !failure && (!nothing || nothing.step !== undefined);
  useSettledRoom(room, columns, {isSettled: Boolean(nothing), answer: round});
  const notesAbove = (
    <SpendingNotes
      part={PART}
      counted={mayHaveNotes ? shown : undefined}
      reachable={mayHaveNotes ? reachable : []}
      chosen={isOutline ? undefined : accounts}
      names={notes.names}
    />
  );
  const figures: ReportFigures = {
    today,
    calendar,
    period,
    choice,
    round,
    pace: isTogether ? undefined : pace,
    notes,
    fallbackCurrency,
    currencies,
    isRoomKnown: !isTogether && (isRoomKnown || !isVisitInTime),
    isTogether,
    isPeriodKnown,
    failure,
    nothing: nothing ?? undefined,
    compare: search.compare,
    onCompare: (next) => onChange({compare: next === 'usual' ? undefined : next}),
  };
  const merchantAlone = wide && isMerchantOpen && (
    <BreakdownPlace columns={columns} isTogether={false} count={0}>
      <SidePlace list={undefined} panel={{ref: merchantRef, isOpen: true}} />
    </BreakdownPlace>
  );
  const rest = () =>
    breakdown?.({figures, columns, room}) ?? (
      <SpendingBreakdown
        {...{figures, columns, room, search, isVisitInTime, categoriesFailure}}
        spending={isPeriodKnown ? spending : undefined}
        onGroup={(by) => onChange({by})}
        merchantPanel={{ref: merchantRef, isOpen: isMerchantOpen}}
      />
    );
  return (
    <div className='flex flex-col gap-8'>
      <section
        aria-label={`${region} in ${period.name}`}
        data-opener-part={PART}
        className='@container'
      >
        {notesAbove}
        <PickedDayKeeper key={round} openDay={search.day}>
          {(pickedDay) => readingOf({...figures, pickedDay})}
        </PickedDayKeeper>
      </section>
      {nothing ? merchantAlone : rest()}
    </div>
  );
}

function PeriodSpending(figures: ReadingProps) {
  const {today, period, choice, pace, notes, failure, pickedDay} = figures;
  const {accounts} = choice;
  const isAsOpened = !choice.period && !accounts && !figures.compare;
  const areNamesIn = notes.accountNames.size > 0;
  const through = pace?.scope.through;
  const isPart = through != null && (period.isRunning || through < period.end);
  const labelOf = (picked: ReadingDay | null) => {
    if (picked) return `Spent, to ${dayLabel(picked.date)}`;
    return isPart ? nameUntil('Spent', period, through) : 'Spent';
  };
  return (
    <SpendingReading
      part={PART}
      period={period}
      today={today}
      pace={pace}
      unscoped={notes.unscoped}
      room={notes.room}
      missingRooms={notes.missingRooms}
      startedAccounts={notes.startedAccounts}
      fallbackCurrency={figures.fallbackCurrency}
      names={notes.names}
      chosen={accounts}
      pickedDay={pickedDay}
      isRoomKnown={figures.isRoomKnown}
      nothing={figures.nothing}
      lineRoom={reportLineRoom(figures.calendar)}
      against={flowAgainst(figures)}
      figureRoom={<LeftOverRoom {...figures} />}
      reasonRoom={missingRateRooms(figures).map(noTotal)}
      deltaRoom={(delta) => (
        <RememberedDelta
          isRemembered={isAsOpened && areNamesIn && pace !== undefined && figures.isRoomKnown}
        >
          <ReportDelta figures={figures}>{delta}</ReportDelta>
        </RememberedDelta>
      )}
      failed={failure && <FailedLoad title="Couldn't load your spending" failure={failure} />}
      above={(picked) => (
        <ReadingLabel note={<UncountedNote figures={figures} part={PART} />}>
          {labelOf(picked)}
        </ReadingLabel>
      )}
    />
  );
}

function RememberedDelta({isRemembered, children}: {isRemembered: boolean; children: ReactNode}) {
  const delta = useRef<HTMLDivElement>(null);
  useMeasured(
    delta,
    isRemembered ? 'delta' : null,
    () => [],
    (element) => rememberDeltaRoom(heightOf(element)),
  );
  return <div ref={delta}>{children}</div>;
}
