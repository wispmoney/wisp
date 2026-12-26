import type {ScopedSpendingPace, SpendingComparison} from '@wisp/contracts';
import {type ComponentProps, useEffect, useEffectEvent, useLayoutEffect, useState} from 'react';
import {createPortal} from 'react-dom';

import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {SideColumn} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';
import {BandMessage} from '@/components/shared/band-message';
import {FailedList, LoadingList, LoadingTogether} from '@/components/shared/list-section';
import {usePageContent} from '@/components/shared/page-status';
import type {ReportChoice} from '@/features/banking/api/report-scope';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useSpendingNotes} from '@/features/banking/api/use-spending-notes';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {SpendingNotes} from '@/features/banking/components/spending-notes';
import {SpendingReading} from '@/features/banking/components/spending-reading';
import {type Against, againstOf} from '@/features/banking/utils/against';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {noData} from '@/features/banking/utils/no-data';
import {
  LONGEST_RANGE,
  type ShownPeriod,
  comparisonOf,
  comparisonsOf,
} from '@/features/banking/utils/shown-period';
import {type SpendingDay, chosenAccounts} from '@/features/banking/utils/spending-days';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useHeldSwap} from '@/hooks/use-held-swap';
import {useIsInTime} from '@/hooks/use-is-in-time';
import type {KeptRoom} from '@/hooks/use-kept-room';
import {useNow} from '@/hooks/use-now';
import {useOpenerLinks} from '@/hooks/use-opener';
import {usePickedDay} from '@/hooks/use-picked-day';
import {dayLabel} from '@/utils/day-labels';

import {
  type useCategories,
  useMerchants,
  useOneOffs,
  useRecurringChanges,
  useTagTotals,
} from '../api/report-reads';
import {useFiguresAccepted} from '../api/use-figures-accepted';
import {useGrouping} from '../hooks/use-grouping';
import {useInOrder} from '../hooks/use-in-order';
import {useShowAll} from '../hooks/use-show-all';
import type {TrendsSearch} from '../types/trends-search';
import {LISTS} from '../utils/list-names';
import {rememberTrendsRows, trendsRows} from '../utils/remembered-rows';
import {Breakdown} from './breakdown';
import {ComparisonChoice, ComparisonRoom} from './comparison-choice';
import {MerchantColumn} from './merchant-details';
import {EveryTransaction, OneOffPurchases, RecurringChanges} from './period-lists';

const PART = 'spending';

type SpendingReportProps = {
  columns: HTMLElement | null;
  room: KeptRoom;
  today: string;
  startDay: number;
  period: ShownPeriod;
  choice: ReportChoice;
  search: TrendsSearch;
  categories: ReturnType<typeof useCategories>;
  onChange: (next: Partial<TrendsSearch>) => void;
  onMerchantClose: () => void;
};

export function SpendingReport({
  columns,
  room,
  today,
  startDay,
  period,
  choice,
  search,
  categories,
  onChange,
  onMerchantClose,
}: SpendingReportProps) {
  const wide = useWide();
  const now = useNow();
  const {accounts} = choice;
  const round = JSON.stringify([choice, today]);
  const [remembered] = useState(trendsRows);

  const reporting = useReportingCurrency();
  const accepted = useFiguresAccepted();
  const connections = useGetAllBankConnections();
  const isVisitInTime = useIsInTime('visit');
  const grouping = useGrouping(search.by, isVisitInTime);
  const {by, sectionName} = grouping;
  const reading = useSpendingReading(today, choice);
  const all = useSpendingReading(today, {...choice, accounts: undefined});
  const merchants = useMerchants(today, choice, by === 'merchant');
  const tags = useTagTotals(today, choice, by === 'tag');
  const oneOffs = useOneOffs(today, choice);
  const changes = useRecurringChanges(today, choice);
  const {coverage, pace, shown, hasNotes, reachable, isRoomKnown, ...notes} = useSpendingNotes({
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
  const isUnknown = pace !== undefined && pace.scope.through === null;
  const totalFailure = useHeldFailure(reading, {
    scope: round,
    section: {missing: !pace, reads: [reporting, all, coverage]},
  });
  const categoriesFailure = useHeldFailure(categories.read, {
    scope: round,
    section: {missing: !spending, reads: [reporting]},
  });
  const merchantsFailure = useHeldFailure(merchants.read, {
    scope: round,
    section: {missing: !merchants.data, reads: [reporting]},
  });
  const tagsFailure = useHeldFailure(tags.read, {
    scope: round,
    section: {missing: !tags.data, reads: [reporting]},
  });
  const failures = {category: categoriesFailure, merchant: merchantsFailure, tag: tagsFailure};
  const oneOffsFailure = useHeldFailure(oneOffs.read, {
    scope: round,
    section: {missing: !oneOffs.data, reads: [reporting]},
  });
  const changesFailure = useHeldFailure(changes.read, {scope: round});

  const hasChanges = period.interval === 'month';
  const hasSettled = (answer: unknown, failure: unknown) => Boolean(answer ?? failure);
  const isSpendingSettled = hasSettled(spending, categoriesFailure);
  const ready = {
    category: isSpendingSettled,
    merchant: isSpendingSettled && hasSettled(merchants.data, merchantsFailure),
    tag: isSpendingSettled && hasSettled(tags.data, tagsFailure),
  };
  const isGroupedReady = ready[by];
  const {key: shownBy, isHeld} = useHeldSwap(by, {scope: round, ready});
  const keepPlace = useEffectEvent(() => room.keepPlace(columns));
  useLayoutEffect(() => {
    if (isGroupedReady) keepPlace();
  }, [by, isGroupedReady]);
  const inOrder = useInOrder(round, [
    isGroupedReady,
    grouping.isByFinal && hasSettled(oneOffs.data, oneOffsFailure),
    !hasChanges || hasSettled(changes.data, changesFailure),
  ]);
  const isGroupKnown = wide || isGroupedReady || isHeld;
  const isOpen = (section: number) => inOrder(section) && isGroupKnown;
  const isPlaced = (section: number) => isOpen(section - 1) && grouping.isByFinal;
  usePageContent(pace !== undefined && spending !== undefined);

  const showsAll = useShowAll(`${shownBy} ${round}`);
  const comparison = comparisonOf(search.compare, period);
  const against = useAgainst({
    period,
    comparison,
    today,
    startDay,
    onChange: (next) => onChange({compare: next === 'usual' ? undefined : next}),
  });

  const totalFailed = pace ? undefined : totalFailure;
  const [waitsForTotal] = useState(!isRoomKnown);
  const isTogether = waitsForTotal && isVisitInTime && !(pace ?? totalFailure);
  const missing = spending && noData(spending, period);
  const notesAbove = (
    <SpendingNotes
      part={PART}
      counted={totalFailed ? undefined : shown}
      reachable={totalFailed ? [] : reachable}
      chosen={accounts}
      names={notes.names}
    />
  );
  if (missing)
    return (
      <>
        {notesAbove}
        <BandMessage title={missing.title}>{missing.detail}</BandMessage>
      </>
    );

  const breakdown = (
    <Breakdown
      today={today}
      period={period}
      choice={choice}
      comparison={comparison}
      grouping={grouping}
      spending={spending}
      merchants={merchants.data}
      tags={tags.data}
      shownBy={shownBy}
      isHeld={isHeld}
      failure={failures[shownBy]}
      hasTotalFailed={totalFailed !== undefined}
      isShown={isOpen(0)}
      search={search}
      showsAll={showsAll}
      onGroup={(next) => {
        room.keepWhole(columns);
        onChange({by: next});
      }}
    />
  );
  const underTotal = (
    <>
      {!wide && breakdown}
      {isOpen(1) ? (
        <>
          {oneOffs.data ? (
            <OneOffPurchases purchases={oneOffs.data.purchases} today={today} />
          ) : (
            oneOffsFailure && (
              <FailedList
                title={LISTS.oneOffs}
                part='oneOffs'
                failedTitle="Couldn't load one-off purchases"
                failure={oneOffsFailure}
              />
            )
          )}
        </>
      ) : (
        <LoadingList
          title={LISTS.oneOffs}
          part='oneOffs'
          isPlaced={wide || isPlaced(1)}
          count={remembered.oneOffs}
          columns={2}
        />
      )}
      {hasChanges &&
        (isOpen(2) ? (
          <>
            {changes.data ? (
              <RecurringChanges changes={changes.data.changes} now={now} />
            ) : (
              changesFailure && (
                <FailedList
                  title={LISTS.changes}
                  part='changes'
                  failedTitle="Couldn't load recurring changes"
                  failure={changesFailure}
                />
              )
            )}
          </>
        ) : (
          <LoadingList
            title={LISTS.changes}
            part='changes'
            isPlaced={isPlaced(2)}
            count={remembered.changes}
            columns={2}
          />
        ))}
      {isOpen(2) && (
        <EveryTransaction
          period={period}
          accounts={accounts && ((pace ?? spending)?.scope.bankAccountIds ?? accounts)}
        />
      )}
    </>
  );
  const isPaceShown = !isUnknown || categoriesFailure !== undefined;
  return (
    <>
      <div className='flex flex-col gap-8'>
        <section
          aria-label={`Spent in ${period.name}`}
          data-opener-part={PART}
          className='@container'
        >
          {notesAbove}
          <PickedReading
            key={round}
            part={PART}
            today={today}
            pace={isPaceShown ? pace : undefined}
            unscoped={notes.unscoped}
            room={notes.room}
            startedAccounts={notes.startedAccounts}
            fallbackCurrency={reading.data?.baseCurrency ?? reporting.data?.currency ?? 'EUR'}
            names={notes.names}
            chosen={accounts}
            openDay={search.day}
            isRoomKnown={isRoomKnown || !isVisitInTime}
            noData={`No data for ${period.name} yet`}
            against={against}
            failed={
              totalFailed && (
                <FailedLoad showsCode title="Couldn't load your spending" failure={totalFailed} />
              )
            }
            above={(picked) => (
              <TotalLabel
                pace={isPaceShown ? pace : undefined}
                period={period}
                accounts={accounts}
                picked={picked}
              />
            )}
          />
        </section>
        {isTogether ? (
          <LoadingTogether
            label='Loading the rest of Trends'
            counts={[
              wide ? 0 : remembered.categories,
              remembered.oneOffs,
              hasChanges ? remembered.changes : 0,
            ].filter((count) => count > 0)}
          />
        ) : (
          underTotal
        )}
      </div>
      {wide &&
        columns &&
        createPortal(
          <SideColumn label={search.merchant ? 'Merchant' : sectionName}>
            {search.merchant ? (
              <MerchantColumn id={search.merchant} onClose={onMerchantClose} />
            ) : (
              breakdown
            )}
          </SideColumn>,
          columns,
        )}
    </>
  );
}

function PickedReading({
  openDay,
  ...reading
}: Omit<ComponentProps<typeof SpendingReading>, 'pickedDay'> & {openDay: string | undefined}) {
  return <SpendingReading pickedDay={usePickedDay(openDay)} {...reading} />;
}

function useAgainst({
  period,
  comparison,
  today,
  startDay,
  onChange,
}: {
  period: ShownPeriod;
  comparison: SpendingComparison;
  today: string;
  startDay: number;
  onChange: (value: SpendingComparison) => void;
}): Against {
  const against = againstOf(period, comparison, {today, startDay});
  const {name} = against;
  const isOffered = comparisonsOf(period).length > 1;
  return {
    ...against,
    roundsSmallChanges: true,
    choice: isOffered ? (
      <ComparisonChoice period={period} value={comparison} name={name} onChange={onChange} />
    ) : undefined,
    widestChoice: <ComparisonRoom name={LONGEST_RANGE} />,
  };
}

function TotalLabel({
  pace,
  period,
  accounts,
  picked,
}: {
  pace: ScopedSpendingPace | undefined;
  period: ShownPeriod;
  accounts: string[] | undefined;
  picked: SpendingDay | null;
}) {
  const linkFrom = useOpenerLinks(PART);
  const through = pace?.scope.through;
  const isPart = through && (period.isRunning || through < period.end);
  const label = () => {
    if (picked) return `Spent, to ${dayLabel(picked.date)}`;
    return isPart ? `Spent so far, to ${dayLabel(through)}` : 'Spent';
  };
  const missing = pace?.excluded.missingBaseAmount ?? 0;
  return (
    <div className='flex min-h-link flex-wrap items-center justify-between gap-x-4 font-text text-delta text-ink-quiet'>
      <p>{label()}</p>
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
