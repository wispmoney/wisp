import type {BankConnection} from '@wisp/contracts';
import {type ComponentProps, type ReactNode, useEffect, useState} from 'react';

import {TextLink} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {PageColumns} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';
import {MessageAbove} from '@/components/shared/lone-message';
import {usePageContent} from '@/components/shared/page-status';
import {useAwaitedBanks} from '@/features/banking/api/use-awaited-banks';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {useSpendingNotes} from '@/features/banking/api/use-spending-notes';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {wordsOf} from '@/features/banking/components/empty-period-words';
import {periodDrill} from '@/features/banking/utils/drill-links';
import type {Arrival} from '@/features/banking/utils/first-fetch';
import {hiddenKeys} from '@/features/banking/utils/hidden-series';
import {periodSearch, shownPeriod} from '@/features/banking/utils/shown-period';
import {type TransactionsSearch, chosenAccounts} from '@/features/banking/utils/spending-days';
import {
  useFiguresCurrencyAccepted,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {useDebouncedValue} from '@/hooks/use-debounced-value';
import {useHeldAnswer} from '@/hooks/use-held-answer';
import {type Failure, type Read, useHeldFailure} from '@/hooks/use-held-failure';
import {useIsInTime} from '@/hooks/use-is-in-time';
import {useNow} from '@/hooks/use-now';
import {useFocusOpener} from '@/hooks/use-opener';
import {usePickedDay} from '@/hooks/use-picked-day';
import type {FirstHome} from '@/utils/first-home';

import {useLatestTransactions, useStandsOut} from '../api/use-home-reads';
import {useEmptyHomePeriod} from '../hooks/use-empty-home-period';
import {useFirstVisit} from '../hooks/use-first-visit';
import type {HomePeriod} from '../hooks/use-home-period';
import {countedDays, periodDays} from '../utils/counted-days';
import {dueRows, dueSoon} from '../utils/due-soon';
import type {HomeSearch} from '../utils/home-search';
import {canCompareMonthBefore, monthJustEnded} from '../utils/last-month';
import {sectionColumns} from '../utils/section-columns';
import {
  STANDS_OUT_ROWS,
  categoryRowCount,
  hasSectionCounts,
  latestRows,
  readSectionCounts,
  rememberSectionCounts,
} from '../utils/section-counts';
import {type HomeSectionKey, inOtherYear, latestHeading} from '../utils/section-names';
import {BalanceColumn} from './balance-summary';
import {ByCategory} from './by-category';
import {ComingUp, UpcomingLink} from './coming-up';
import {CountedRange} from './counted-range';
import {FirstImportLine} from './first-import-line';
import {ActionBone, HomeBones} from './home-bones';
import {FailedSection, HomeSection, LoadingSection, SectionNote} from './home-section';
import {HomeStack} from './home-stack';
import {KeptRoom} from './kept-room';
import {LastMonthLine} from './last-month-line';
import {AllTransactionsLink, LatestTransactions} from './latest-transactions';
import {RememberedRoom} from './remembered-room';
import {SpendingPanel} from './spending-panel';
import {StandsOut} from './stands-out';

const FIGURES: readonly HomeSectionKey[] = ['categories', 'standsOut'];
const FOLLOWS_PERIOD: HomeSectionKey[] = ['categories', 'latest'];
const RESTS_AFTER_MS = 120;

export function HomeSections({
  connections,
  connectionsRead,
  failure,
  known,
  waitsForMessage,
  recalculating,
  message,
  arrival,
  search,
  chosen,
  mayBeEmpty,
  firstHome,
}: {
  connections: BankConnection[] | undefined;
  connectionsRead: Read;
  failure: Failure | undefined;
  known: boolean;
  waitsForMessage: boolean;
  recalculating: boolean;
  message?: ReactNode;
  arrival: Arrival;
  search: HomeSearch;
  chosen: HomePeriod;
  mayBeEmpty: boolean;
  firstHome: FirstHome | null;
}) {
  const {calendar, asked, isAsked, scope, keptWith} = chosen;
  const {today, startDay} = calendar;
  const now = useNow();
  const wide = useWide();
  const {main, side} = sectionColumns(wide);
  const sections = [...main, ...side];
  const [earlier, setEarlier] = useState(() => ({recalculating, counts: readSectionCounts()}));
  if (earlier.recalculating !== recalculating)
    setEarlier({recalculating, counts: readSectionCounts()});
  const counts = hasSectionCounts(sections) ? readSectionCounts() : earlier.counts;
  const reporting = useReportingCurrency();
  const {data: settings} = reporting;
  const accepted = useFiguresCurrencyAccepted();
  const isVisitInTime = useIsInTime('visit');

  const {accounts} = search;
  const reading = useSpendingReading(today, scope);
  const recurring = useGetRecurringSeries(today, {refresh: true});
  const standsOutRead = useStandsOut(today, {enabled: !recalculating});
  const hasData = Boolean(reading.data?.firstDate);
  const isEmptyKnown = !mayBeEmpty || hasData;
  const isBelieved = (hasAny: boolean) => hasAny || isEmptyKnown;
  useFocusOpener();
  const comingFailure = useHeldFailure(recurring);
  const all = useSpendingReading(today, {...scope, accounts: undefined});
  const {coverage, pace, hasNotes, isRoomKnown, isFailureSettled, ...notes} = useSpendingNotes({
    today,
    scope,
    periodEnd: isAsked ? asked.end : undefined,
    reading,
    all,
    isCurrencyKnown: known,
    isAccepted: ({lastCoveredDay, baseCurrency}) =>
      isBelieved(lastCoveredDay !== null) && accepted(baseCurrency),
    hadNotes: counts.hasNotes > 0,
    areNamesRead: connectionsRead.fetchStatus !== 'fetching',
    isInTime: isVisitInTime,
  });
  const period = isAsked || !pace ? asked : shownPeriod({period: pace.start}, calendar);
  const awaited = useAwaitedBanks({
    today,
    coverage,
    scope: recurring.data?.scope,
  });
  const fallbackCurrency = reading.data?.baseCurrency ?? settings?.currency ?? 'EUR';
  const heldFailure = useHeldFailure(reading, {
    scope: JSON.stringify(scope),
    section: {missing: !pace, reads: [reporting, all, coverage]},
  });
  const spendingFailure = recalculating ? undefined : heldFailure;

  const empty = useEmptyHomePeriod(
    {
      pace,
      period,
      isAsked,
      accounts,
      arrival,
      hasFailed: heldFailure !== undefined,
      isOff: recalculating,
    },
    calendar,
  );
  const nothing =
    empty &&
    wordsOf(empty, ({name, query}) => (
      <TextLink to='/' resetScroll={false} search={{accounts, ...periodSearch(query)}}>
        Show {name}
      </TextLink>
    ));
  const pickedDay = usePickedDay(search.day, keptWith(period));
  const inPeriod = pace && periodDays(pace, today);
  const counted = (inPeriod && countedDays(inPeriod, pickedDay.day)) ?? undefined;
  const isPartOfPeriod = (day: string | undefined) =>
    day !== undefined && period.start <= day && day < (period.isRunning ? today : period.end);
  const addressedDay = isPartOfPeriod(pickedDay.day) ? pickedDay.day : undefined;
  const countedDay = counted?.isPicked ? counted.through.date : undefined;
  const throughDay = counted ? countedDay : addressedDay;
  const lastRested = useDebouncedValue(throughDay, RESTS_AFTER_MS);
  const restedDay = isPartOfPeriod(lastRested) ? lastRested : undefined;
  const listPeriod = JSON.stringify(scope);
  const latestTo = restedDay ?? period.end;
  const isUndated = recalculating && !isAsked;
  const hasYears = isUndated || [period.start, period.end].some((day) => inOtherYear(day, today));
  const listedTo = (to: string) =>
    isUndated ? {accounts} : {days: {from: period.start, to}, accounts};
  const wholePeriod = useLatestTransactions(listedTo(period.end));
  const latest = useLatestTransactions(listedTo(latestTo));
  const latestFailure = useHeldFailure(latest, {scope: `${listPeriod} ${latestTo}`});
  const isPeriodKnown = isAsked || recalculating || Boolean(pace ?? spendingFailure);
  const isListBelieved = isPeriodKnown && isBelieved(Boolean(latest.data?.transactions.length));
  const listed = useHeldAnswer(isListBelieved ? latest.answer : undefined, listPeriod);
  const headedTo = (to: string | undefined) =>
    to === period.end && period.isRunning ? undefined : to;
  const allTransactions: TransactionsSearch = {
    ...(!isUndated && periodDrill(period.start, throughDay ?? period.end)),
    ...chosenAccounts(pace, accounts),
  };

  const hidden = hiddenKeys(recurring.data);
  const standsOut =
    known &&
    standsOutRead.data &&
    isBelieved(standsOutRead.data.items.length > 0) &&
    accepted(standsOutRead.data.baseCurrency)
      ? {
          ...standsOutRead.data,
          items: standsOutRead.data.items.filter(
            (item) => !('series' in item) || !hidden.has(item.series.key),
          ),
        }
      : undefined;
  const standsOutFailure = useHeldFailure(standsOutRead, {
    section: {missing: !standsOut, reads: [reporting]},
  });
  const dueRead = recurring.data && dueRows(dueSoon(recurring.data, today));
  const due = dueRead && isBelieved(dueRead.shown.length > 0) ? dueRead : undefined;

  const rows = latestRows(wide);
  const isChosen = isAsked || accounts !== undefined;
  const view = isChosen
    ? ({
        categories: 'chosenCategories',
        latest: 'chosenLatest',
        notes: 'chosenNotesRoom',
        delta: 'chosenDeltaRoom',
      } as const)
    : ({
        categories: 'categories',
        latest: 'latest',
        notes: 'notesRoom',
        delta: 'deltaRoom',
      } as const);
  const seen = (part: 'categories' | 'latest') => (counts[view[part]] < 0 ? part : view[part]);
  const periodRows = isListBelieved
    ? wholePeriod.data && Math.min(rows, wholePeriod.data.transactions.length)
    : undefined;
  const latestCount = periodRows === undefined ? undefined : Math.max(1, periodRows);
  const standsOutCount = standsOut && Math.min(STANDS_OUT_ROWS, standsOut.items.length);
  const dueCount = due?.shown.length;
  const dueMore = due?.more ?? 0;
  const categoryCount = pace && Math.max(1, categoryRowCount(pace.categories.length).all);
  const isRead = connections !== undefined;
  const lastMonth = monthJustEnded(calendar);
  const isRunningMonth = period.interval === 'month' && period.start === lastMonth?.running.start;
  const hasLastMonth =
    pace && isRunningMonth ? canCompareMonthBefore(pace, period, calendar) : undefined;
  const runningMonth = Number(lastMonth?.running.start.replace(/-/g, ''));
  const mayHaveLastMonth = accounts !== undefined || counts.noLastMonthIn !== runningMonth;
  const [couldHaveLastMonth] = useState(mayHaveLastMonth);
  const keepsLastMonth = couldHaveLastMonth || mayHaveLastMonth || hasLastMonth;
  useEffect(() => {
    if (hasData && hasNotes !== undefined && !isAsked)
      rememberSectionCounts({hasNotes: Number(hasNotes)});
  }, [hasData, hasNotes, isAsked]);
  useEffect(() => {
    if (hasLastMonth !== undefined && accounts === undefined)
      rememberSectionCounts({noLastMonthIn: hasLastMonth ? 0 : runningMonth});
  }, [hasLastMonth, accounts, runningMonth]);
  useEffect(() => {
    if (!isRead || !hasData) return;
    if (categoryCount !== undefined) rememberSectionCounts({[view.categories]: categoryCount});
    if (latestCount !== undefined) rememberSectionCounts({[view.latest]: latestCount});
    if (standsOutCount !== undefined) rememberSectionCounts({standsOut: standsOutCount});
    if (dueCount !== undefined) rememberSectionCounts({due: dueCount, dueMore});
  }, [
    isRead,
    hasData,
    view.categories,
    view.latest,
    categoryCount,
    latestCount,
    standsOutCount,
    dueCount,
    dueMore,
  ]);

  const loaded: Record<HomeSectionKey, unknown> = {
    categories: pace,
    standsOut,
    coming: due,
    latest: listed,
  };
  const failures: Record<HomeSectionKey, Failure | undefined> = {
    categories: spendingFailure,
    standsOut: standsOutFailure,
    coming: comingFailure,
    latest: latestFailure,
  };
  usePageContent(
    !recalculating &&
      reporting.fetchStatus !== 'fetching' &&
      Boolean(pace) &&
      sections.every((key) => loaded[key] !== undefined),
  );
  const firstVisit = useFirstVisit({
    columns: [['spending', ...main], wide ? ['balance', ...side] : side],
    isChosen,
    isRoomKnown: isRoomKnown || recalculating,
    isInTime: isVisitInTime,
    isFigureSettled: recalculating || Boolean(pace ?? (isFailureSettled && spendingFailure)),
    isAnswered: (key) =>
      key === 'balance'
        ? (known && isRead) || failure !== undefined
        : Boolean(loaded[key] ?? failures[key]) || (recalculating && FIGURES.includes(key)),
  });
  const rowsLoading: Record<HomeSectionKey, number> = {
    categories: counts[seen('categories')],
    standsOut: Math.min(STANDS_OUT_ROWS, counts.standsOut),
    coming: counts.due,
    latest: Math.min(rows, counts[seen('latest')]),
  };

  const rangeRoom = <CountedRange period={period} />;
  const usualRoom = view.categories === 'categories' ? 0 : counts.categoriesRoom;

  const content: Record<HomeSectionKey, ReactNode> = {
    categories: pace && (
      <>
        {inPeriod && counted && !empty ? (
          <ByCategory
            pace={pace}
            period={period}
            periodDays={inPeriod}
            counted={counted}
            chosen={accounts}
            onReset={pickedDay.reset}
            remembersAs={view.categories}
            usualRoom={usualRoom}
          />
        ) : (
          <HomeSection part='categories' note={rangeRoom}>
            <RememberedRoom as={`${view.categories}Room`} isRemembered={hasData} height={usualRoom}>
              <EmptyText title='No spending in this period' />
            </RememberedRoom>
          </HomeSection>
        )}
      </>
    ),
    standsOut: standsOut && <StandsOut standsOut={standsOut} now={now} />,
    coming: due && (
      <ComingUp items={due.shown} more={due.more} today={today} awaited={awaited.of} />
    ),
    latest: listed && (
      <LatestTransactions
        transactions={listed.transactions.slice(0, rows)}
        headedTo={headedTo(listed.to)}
        pickedDay={listed.to === period.end ? undefined : listed.to}
        today={today}
        withYear={hasYears}
        all={allTransactions}
        roomFor={periodRows ?? 0}
        remembersAs={view.latest}
        isRemembered={hasData}
        nothing='No transactions in this period'
      />
    ),
  };
  const failedTitles: Record<HomeSectionKey, string> = {
    categories: '',
    standsOut: "Couldn't load what stands out",
    coming: "Couldn't load upcoming payments and income",
    latest: "Couldn't load your latest transactions",
  };
  const heights: Partial<Record<HomeSectionKey, number>> = {
    categories: Math.max(usualRoom, counts[`${seen('categories')}Room`]),
    latest: counts[`${seen('latest')}Room`],
    standsOut: counts.standsOutRoom,
    coming: counts.dueRoom,
  };
  const headings: Partial<
    Record<HomeSectionKey, Omit<ComponentProps<typeof LoadingSection>, 'part' | 'count'>>
  > = {
    categories: {note: <CountedRange isLoading period={period} />},
    coming: {
      action: (
        <ActionBone>
          <UpcomingLink more={counts.dueMore} />
        </ActionBone>
      ),
    },
    latest: {
      ...latestHeading(headedTo(latestTo), today),
      action: <AllTransactionsLink search={allTransactions} />,
      withYear: hasYears,
    },
  };
  const sectionOf = (key: HomeSectionKey) => {
    const count = rowsLoading[key];
    const failed = failures[key];
    if (loaded[key] !== undefined) return content[key];
    if (failed)
      return key === 'categories' ? (
        <FailedSection part={key} count={count} height={heights[key]} note={rangeRoom}>
          <SectionNote>Your categories appear once your spending loads.</SectionNote>
        </FailedSection>
      ) : (
        <FailedSection
          part={key}
          count={count}
          height={heights[key]}
          title={failedTitles[key]}
          failure={failed}
        />
      );
    return <LoadingSection part={key} count={count} height={heights[key]} {...headings[key]} />;
  };
  const saysFailed = (key: HomeSectionKey) => loaded[key] === undefined && Boolean(failures[key]);
  const isGone = (key: HomeSectionKey) =>
    empty !== null &&
    (key === 'categories' ||
      (key === 'latest' && (listed ? listed.transactions.length === 0 : !latestFailure)));
  const columnOf = (keys: HomeSectionKey[]) => {
    const isShown = (key: HomeSectionKey) => firstVisit.isOpen(key) || firstVisit.isPlaced(key);
    const waiting = keys.filter((key) => !isShown(key) && rowsLoading[key] > 0);
    const grey = firstVisit.hasSizes ? waiting : [];
    return (
      <>
        {keys.filter(isShown).map((key) => (
          <KeptRoom
            key={key}
            isLoading={loaded[key] === undefined && !saysFailed(key)}
            remembersAs={key === 'standsOut' ? 'standsOutSectionRoom' : undefined}
            isRemembered={hasData}
            isGone={isGone(key)}
            isKept={FOLLOWS_PERIOD.includes(key) || loaded[key] === undefined || saysFailed(key)}
          >
            {sectionOf(key)}
          </KeptRoom>
        ))}
        {waiting.length > 0 && (
          <HomeBones
            label={keys === main ? 'Loading the rest of Home' : undefined}
            sections={grey.map((part) => ({
              part,
              count: rowsLoading[part],
              height: heights[part],
              ...headings[part],
            }))}
          />
        )}
      </>
    );
  };

  return (
    <PageColumns
      sideScrolls
      main={
        <>
          <MessageAbove>{message}</MessageAbove>
          <HomeStack sweeps={recalculating} waitsForMessage={waitsForMessage}>
            {firstHome && <FirstImportLine importIds={firstHome.importIds} />}
            <SpendingPanel
              today={today}
              startDay={startDay}
              period={period}
              search={search}
              pace={pace}
              firstDate={reading.data?.firstDate ?? undefined}
              nothing={nothing ?? undefined}
              remembersAs={view}
              rooms={isRoomKnown ? {} : {notes: counts[view.notes], delta: counts[view.delta]}}
              periodDays={inPeriod}
              pickedDay={pickedDay}
              fallbackCurrency={fallbackCurrency}
              failure={spendingFailure}
              isRoomKnown={isRoomKnown}
              recalculating={recalculating}
              lastMonth={
                lastMonth &&
                keepsLastMonth && (
                  <LastMonthLine
                    {...{pace, accounts, today}}
                    month={lastMonth.ended}
                    isShown={isRunningMonth && hasLastMonth !== false}
                    currency={fallbackCurrency}
                  />
                )
              }
              {...notes}
            />
            {columnOf(main)}
          </HomeStack>
        </>
      }
      side={
        wide && (
          <HomeStack sweeps={recalculating}>
            <BalanceColumn
              isAwaited={recalculating}
              connections={known ? connections : undefined}
              failure={failure}
              now={now}
              accounts={{
                total: counts.balanceRoom,
                hasDay: counts.balanceDay > 0,
                count: counts.accounts,
                height: counts.accountsRoom,
              }}
            />
            {columnOf(side)}
          </HomeStack>
        )
      }
    />
  );
}
