import {useNavigate, useRouter} from '@tanstack/react-router';
import {BANK_TRANSACTION_BULK_MAX_IDS, BANK_TRANSACTION_SEARCH_MAX_LENGTH} from '@wisp/contracts';
import {
  ArrowDownUp,
  CircleCheck,
  Download,
  Ellipsis,
  ListChecks,
  Shapes,
  SlidersHorizontal,
  Tag,
  Undo2,
} from 'lucide-react';
import {type RefObject, memo, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {SearchField} from '@/components/core/field';
import {GroupTop} from '@/components/core/group-top';
import {IconButton} from '@/components/core/icon-button';
import {Layer} from '@/components/core/layer';
import {ListEnd} from '@/components/core/list-end';
import {MenuItem, StepMenu} from '@/components/core/menu';
import {NoMatches} from '@/components/core/no-matches';
import {notice} from '@/components/core/notice';
import {PageColumns, PageFrame} from '@/components/core/page-columns';
import {PageTitle} from '@/components/core/page-title';
import {StateBlock} from '@/components/core/state-block';
import {TitleLine} from '@/components/core/title-line';
import {useLowAndWide, useWide} from '@/components/core/use-wide';
import {GroupBones} from '@/components/shared/group-bones';
import {LoneMessage, MessageAbove} from '@/components/shared/lone-message';
import {MessagePlace} from '@/components/shared/message-place';
import {Outline} from '@/components/shared/outline';
import {usePageContent} from '@/components/shared/page-status';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {usePageState} from '@/features/add-data/use-page-state';
import {toBankTransactionFilter} from '@/features/banking/api/bank-transaction-filter-params';
import {useCloseTask, useWaitingTask} from '@/features/banking/api/closed-tasks';
import {useBankTransactionLedger} from '@/features/banking/api/use-bank-transaction-ledger';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useHasNoBankAccounts} from '@/features/banking/api/use-has-no-bank-accounts';
import {FirstFetchFailedMessage} from '@/features/banking/components/first-fetch-failed';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import {MissingAmountsAtEnd} from '@/features/banking/components/missing-amounts';
import {
  BANK_TRANSACTION_FILTER_KEYS,
  type BankTransactionSearchParams,
} from '@/features/banking/types/bank-transaction';
import {isDefaultSort, sortLabel} from '@/features/banking/utils/bank-transaction-sort';
import {countActiveFilters, isFilterSet} from '@/features/banking/utils/drill-filters';
import {firstFetchFailure} from '@/features/banking/utils/first-fetch';
import {type PageState, isMessageAlone, withoutCurrency} from '@/features/banking/utils/page-state';
import {useCurrencyAnswer} from '@/features/reporting-currency/api/use-reporting-currency';
import {RecalculatingTotals} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useBackSteps} from '@/hooks/use-back-steps';
import {useBankTransactionInspector} from '@/hooks/use-bank-transaction-inspector';
import {useIsOnline} from '@/hooks/use-connection';
import {useDebouncedValue} from '@/hooks/use-debounced-value';
import {useEntryDraft} from '@/hooks/use-entry-draft';
import {useEscape} from '@/hooks/use-escape';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useRowSelection} from '@/hooks/use-row-selection';
import {useIsNextLoading} from '@/hooks/use-shown-entry';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';
import {canTakeFocusBack} from '@/utils/is-shown';
import {noMatchesTitle} from '@/utils/no-matches-title';
import {offlineReason} from '@/utils/offline-reason';
import {savedDataStatus} from '@/utils/query-status';

import {useBankTransactionFilterLabels} from '../hooks/use-bank-transaction-filter-labels';
import {useBulkEdit} from '../hooks/use-bulk-edit';
import {useDatesWithoutData} from '../hooks/use-dates-without-data';
import {useExportView} from '../hooks/use-export-view';
import {useNoteWithList} from '../hooks/use-note-with-list';
import {organizingIn, useOrganize} from '../hooks/use-organize';
import {UNDO_LAST_BULK_EDIT, useMenuUndo} from '../hooks/use-undo-bulk-edit';
import {useWithoutGoneTags} from '../hooks/use-without-gone-tags';
import {type Chip, SORT_BY, chipsOf} from '../utils/chips';
import type {Sort} from '../utils/drafts';
import type {Facet} from '../utils/facets';
import {isWithinYear, missingAmountsOf, transactionCount} from '../utils/lines';
import type {BulkPicks} from './bulk/bulk-draft';
import {BulkEditing, type BulkSheetState} from './bulk/bulk-editing';
import {Categorize} from './categorize/categorize';
import {DatedRowBones, NextRowBones} from './dated-row-bones';
import {DatesWithoutData} from './dates-without-data';
import {TransactionDetails} from './details/transaction-details';
import {FilterChips} from './filter-chips';
import {SortPane} from './filter-facets';
import {FiltersLayer} from './filters-layer';
import {COUNTS_FAILED, ListMeta} from './list-meta';
import {Organize} from './organize/organize';
import {TransactionList} from './transaction-list';
import {MetaSummary, ViewTotals} from './view-summary';
import {WaitingNote} from './waiting-note';

declare module '@tanstack/react-router' {
  interface HistoryState {
    oneByOneOpened?: boolean;
  }
}

const ROWS_IN_A_DAY = [2, 1, 3, 2];
const NOUN = 'transactions';
const ALL_CATEGORIZED = 'All categorized';
const NOTHING_YET = 'No transactions yet';
const LOAD_FAILED = "Couldn't load transactions";
const TOTALS_FAILED = "Couldn't load the totals";

type FiltersState = {open: boolean; run: number; direct?: Facet; opener: HTMLElement | null};

type PageProps = {searchParams: BankTransactionSearchParams};

export function TransactionsPage(props: PageProps) {
  return (
    <WaitingPage name='Transactions'>
      <Ledger {...props} />
    </WaitingPage>
  );
}

function Ledger({searchParams: asked}: PageProps) {
  const navigate = useNavigate({from: '/transactions/'});
  const searchParams = useWithoutGoneTags(asked);
  const router = useRouter();
  const wide = useWide();
  const today = useLocalDate();
  const transactionId = searchParams.transactionId;
  const {openTransaction, closeTransaction, detailsOpener} = useBankTransactionInspector();
  const [detailsHost, setDetailsHost] = useState<HTMLDivElement | null>(null);
  const {
    pages,
    transactions,
    total,
    totals,
    totalsPlaceholder,
    totalsRead,
    dayTotals,
    isFiltered,
    filters,
    sort,
  } = useBankTransactionLedger(searchParams);
  const rows = [...new Map(transactions.map((row) => [row.id, row])).values()];
  const labels = useBankTransactionFilterLabels(filters, today);
  const {reviewCounts, ...countsRead} = useGetBankTransactionReviewCounts();
  const uncategorized = reviewCounts?.uncategorized ?? 0;
  const waiting = useWaitingTask(reviewCounts);
  const closeTask = useCloseTask();

  const selection = useRowSelection(
    rows.map(({id}) => id),
    JSON.stringify({filters, sort}),
    BANK_TRANSACTION_BULK_MAX_IDS,
  );
  const [bulkSheet, setBulkSheet] = useState<BulkSheetState | null>(null);
  const pickingFrom = useRef<HTMLElement | null>(null);
  const cancelPicking = useRef<HTMLButtonElement>(null);
  const endedWithoutRing = useRef(false);
  const [hasPicked, setHasPicked] = useState(false);
  const closeBulkSheet = () => setBulkSheet((sheet) => sheet && {...sheet, open: false});
  const endPicking = () => {
    endedWithoutRing.current = !document.querySelector(':focus-visible');
    closeBulkSheet();
    selection.end();
  };
  const isSheetOpen = bulkSheet?.open ?? false;
  const bulk = useBulkEdit({isSheetOpen, onSaved: endPicking});
  const isLocked = bulk.sent !== null;
  const isSaving = isLocked && bulk.phase !== 'unreachable';
  const isListCurrent = !pages.isPlaceholderData;
  const picking = selection.isActive || isLocked;
  if (bulkSheet?.open && !picking) setBulkSheet({...bulkSheet, open: false});
  const wasPicking = useRef(false);
  const showsReturn = useRef(false);
  useEffect(() => {
    if (wasPicking.current && !picking) {
      const origin = pickingFrom.current;
      const fallback = document.querySelector<HTMLElement>('main [data-details-fallback]');
      const canReturn = canTakeFocusBack(origin) && !origin.matches(':disabled');
      const target = canReturn ? origin : fallback;
      target?.focus({
        preventScroll: true,
        ...(endedWithoutRing.current && !showsReturn.current && {focusVisible: false}),
      });
      // WebKit: scrolls to what takes the focus a moment later, after the page's place has been read.
      if (showsReturn.current) target?.scrollIntoView({block: 'nearest'});
    }
    showsReturn.current = false;
    endedWithoutRing.current = false;
    wasPicking.current = picking;
  }, [picking]);
  const pickNone = (from: HTMLElement | null) => {
    pickingFrom.current = from;
    setHasPicked(true);
    flushSync(selection.startEmpty);
    const cancel = cancelPicking.current!;
    cancel.focus();
    if (transactionId) closeTransaction(false, cancel);
  };
  const sayTooMany = () =>
    notice(
      `Select up to ${BANK_TRANSACTION_BULK_MAX_IDS}, or all ${total.toLocaleString()} at once`,
    );
  const pick = (id: string, {range, from}: {range?: boolean; from?: HTMLElement} = {}) => {
    if (isLocked || !isListCurrent) return;
    if (!picking) {
      pickingFrom.current = from ?? null;
      setHasPicked(true);
      if (transactionId) closeTransaction(false, from);
    }
    const picked = selection.toggle(id, {range});
    if (picked === 0) endPicking();
    else if (picked > BANK_TRANSACTION_BULK_MAX_IDS) sayTooMany();
  };
  useEscape((event) => {
    if (!picking || isLocked || bulkSheet?.open || transactionId) return;
    if (event.target instanceof Element && event.target.closest('[data-layer]')) return;
    showsReturn.current = true;
    endPicking();
  });
  useBackSteps({
    open: Number(picking) + Number(picking && isSheetOpen),
    isWaiting: transactionId !== undefined,
    closeTo: (open) => {
      if (open > 0) closeBulkSheet();
      else if (isSaving) return 'stays';
      else {
        bulk.giveUp();
        endPicking();
      }
      return 'closed';
    },
  });
  const picks: BulkPicks = {
    selection: selection.allMatching
      ? {filter: toBankTransactionFilter(filters)}
      : {transactionIds: selection.selectedIds},
    selected: selection.allMatching ? total : selection.selectedIds.length,
    matching: total,
    filters: selection.allMatching ? filters : null,
    rows: rows.filter(({id}) => selection.isSelected(id)),
  };

  const [layer, setLayer] = useState<FiltersState>({open: false, run: 0, opener: null});
  const filtersButton = useRef<HTMLButtonElement>(null);
  const openLayer = (opener: HTMLElement | null, direct?: Facet) =>
    setLayer((current) => ({open: true, run: current.run + 1, direct, opener}));
  const closeLayer = () => setLayer((current) => ({...current, open: false}));

  const clearKeys = (keys: readonly string[]) =>
    navigate({
      search: (prev) => ({
        ...prev,
        ...Object.fromEntries(keys.map((key) => [key, undefined])),
      }),
    });
  const [sorting, setSorting] = useState<{open: boolean; opener: HTMLElement | null}>({
    open: false,
    opener: null,
  });
  const openSorting = (opener: HTMLElement | null) => setSorting({open: true, opener});

  const removeChip = (key: Chip['key']) => clearKeys([key]);
  const chipKeys = BANK_TRANSACTION_FILTER_KEYS.filter((key) => key !== 'search');
  const filterCount = chipKeys.filter((key) => isFilterSet(filters[key])).length;
  const focusFilters = () => filtersButton.current?.focus({preventScroll: true});
  const chipOrFilters = (opener: HTMLElement | null) =>
    canTakeFocusBack(opener) ? opener : filtersButton.current;
  const applySort = (order: Sort) => {
    setSorting((current) => ({...current, open: false}));
    void navigate({
      search: (prev) => ({...prev, sort: isDefaultSort(order) ? undefined : order}),
    });
  };
  const clearAndFocusFilters = (keys: readonly string[]) =>
    void clearKeys(keys).then(() => requestAnimationFrame(focusFilters));
  const clearChips = () => clearAndFocusFilters([...chipKeys, 'sort']);
  const clearEverything = () => clearAndFocusFilters([...BANK_TRANSACTION_FILTER_KEYS, 'sort']);
  const chips = chipsOf(labels, isDefaultSort(sort) ? null : sortLabel(sort));
  const clearsSearch = chips.length > 0 ? 'Clear search and filters' : 'Clear search';
  const clearLabel = filters.search?.trim() ? clearsSearch : 'Clear filters';
  const settings = Object.fromEntries(
    chips.map(({key}) => [key, JSON.stringify(key === 'sort' ? sort : filters[key])]),
  );
  const applyLayer: Parameters<typeof FiltersLayer>[0]['onApply'] = (next) => {
    closeLayer();
    void navigate({
      search: (prev) => ({
        ...prev,
        ...Object.fromEntries(BANK_TRANSACTION_FILTER_KEYS.map((key) => [key, undefined])),
        ...next,
        search: prev.search,
      }),
    });
  };
  const showFlow = (cashFlow: 'SPENDING' | 'INCOME') =>
    void navigate({search: (prev) => ({...prev, cashFlows: [cashFlow]})});

  const closeNote = () => {
    if (waiting.task) closeTask(waiting.task);
  };
  const showWaiting = () =>
    void navigate({search: (prev) => ({...prev, uncategorized: undefined, waiting: true})});
  const showUncategorized = () =>
    void navigate({search: (prev) => ({...prev, waiting: undefined, uncategorized: true})});

  const status = savedDataStatus(pages);
  const failure = useHeldFailure(
    {...pages, isError: status.isError},
    {scope: JSON.stringify([filters, sort])},
  );
  const heldTotalsFailure = useHeldFailure(totalsRead, {scope: JSON.stringify(filters)});
  const countsFailure = useHeldFailure({...countsRead, data: reviewCounts});
  const isError = failure !== undefined;
  const isListPending = status.isPending && !isError;
  const hasNoAccounts = useHasNoBankAccounts() && isListPending;
  const isListEmpty =
    !isFiltered &&
    (hasNoAccounts || (!isListPending && !isError && !pages.isPlaceholderData && total === 0));
  const currency = useCurrencyAnswer();
  const page = usePageState({...currency, hasData: !isListEmpty});
  const state = isListEmpty ? withoutCurrency(page) : page;
  const isUnread = isListPending || state.is === 'unread';
  const isListIn = !isUnread && !isError && !isListEmpty && (rows.length > 0 || isListCurrent);
  const areCountsAnswered =
    reviewCounts !== undefined ||
    countsRead.failureCount > 0 ||
    countsRead.fetchStatus === 'paused';
  const {
    isTogether,
    note,
    room: noteRoom,
  } = useNoteWithList({
    round: JSON.stringify({filters, sort}),
    isListIn,
    isListCurrent,
    isAnswered: (areCountsAnswered && waiting.isAnswered) || Boolean(filters.uncategorized),
    isClosed: waiting.isClosed,
    isClosing: waiting.isClosing,
    waiting:
      reviewCounts?.waitingUntil && !filters.uncategorized
        ? {count: reviewCounts.waiting, until: reviewCounts.waitingUntil}
        : null,
  });
  const isPending = isUnread || isTogether;
  const isEmpty = isListEmpty && state.is !== 'unread';
  const isAlone = isEmpty && (state.is !== 'firstFetch' || isMessageAlone(state));
  const recalculating = state.is === 'recalculating';
  const totalsFailure = recalculating ? undefined : heldTotalsFailure;
  usePageContent(rows.length > 0 && !isPending && !recalculating);
  const settled = !pages.isPlaceholderData && !isPending;
  const noMatches = settled && rows.length === 0;
  const onlyUncategorized = Boolean(filters.uncategorized) && countOtherFilters(filters) === 0;
  const view = JSON.stringify(filters);
  const [announced, setAnnounced] = useState<{
    view: string;
    text: string | null;
    isChanged: boolean;
  }>({view, text: '', isChanged: false});
  const withoutDates = {...filters, date: undefined, bankAccountIds: undefined};
  const isOnlyDated = !filters.search?.trim() && countActiveFilters(withoutDates) === 0;
  const datesWithoutData = useDatesWithoutData({
    dates: filters.date,
    accounts: filters.bankAccountIds,
    isAsked: noMatches && isOnlyDated,
  });
  const query = filters.search?.trim();
  const searched = query ? {query} : {what: 'transactions'};
  const noMatchesSaid = () => {
    const {empty} = datesWithoutData;
    return empty ? `${empty.title}. ${empty.detail}` : noMatchesTitle(searched);
  };
  const wasWaiting = Boolean(currency.settings?.recalculating);
  const emptySaid = state.is === 'bankFailed' && wasWaiting ? '' : emptyResult(state);
  const resultsText = () => {
    if (isEmpty) return emptySaid;
    if (noMatches) return onlyUncategorized ? ALL_CATEGORIZED : noMatchesSaid();
    return transactionCount(total);
  };
  const isFetched =
    settled && !isError && pages.fetchStatus !== 'fetching' && !datesWithoutData.isReading;
  if (announced.view !== view) setAnnounced({view, text: null, isChanged: true});
  else if (announced.text && isEmpty && announced.text !== emptySaid)
    setAnnounced({...announced, text: emptySaid});
  else if (announced.text === null && isFetched) setAnnounced({...announced, text: resultsText()});
  const heading = useRef<HTMLHeadingElement>(null);
  const isEmptied = isEmpty && announced.isChanged && announced.text !== null;
  useEffect(() => {
    if (isEmptied && !document.querySelector(':focus'))
      heading.current?.focus({preventScroll: true});
  }, [isEmptied]);

  const organize = useOrganize(organizingIn(searchParams));
  const moreButton = useRef<HTMLButtonElement>(null);

  const categorizeButton = useRef<HTMLButtonElement>(null);
  const categorizeList = filters.waiting ? 'waiting' : 'uncategorized';
  const counted = filters.waiting ? reviewCounts?.waiting : reviewCounts?.uncategorized;
  const hasNoneLeft = counted === 0 && !countsRead.isError;
  useLayoutEffect(() => {
    if (hasNoneLeft && categorizeButton.current?.matches(':focus'))
      heading.current!.focus({preventScroll: true});
  }, [hasNoneLeft]);
  const categorize = (filters.uncategorized || filters.waiting) && (
    <Button
      ref={categorizeButton}
      variant='text'
      className={cn('justify-self-start', hasNoneLeft && 'invisible')}
      icon={<Shapes />}
      onClick={() =>
        void navigate({
          search: (prev) => ({...prev, oneByOne: true}),
          state: {oneByOneOpened: true},
        })
      }
    >
      Categorize
    </Button>
  );

  const metaStart = () => {
    if (isFiltered) {
      if (!settled || noMatches) return null;
      if (totalsFailure)
        return <FailedLoad size='line' isInRow title={TOTALS_FAILED} failure={totalsFailure} />;
      return (
        totals &&
        !totalsPlaceholder && (
          <MetaSummary
            totals={totals}
            cashFlows={filters.cashFlows}
            recalculating={recalculating}
          />
        )
      );
    }
    if (uncategorized > 0)
      return (
        <Button variant='text' onClick={showUncategorized}>
          {uncategorized.toLocaleString()} uncategorized
        </Button>
      );
    if (countsFailure)
      return <FailedLoad size='line' isInRow title={COUNTS_FAILED} failure={countsFailure} />;
    if (!reviewCounts) return null;
    if (reviewCounts.categorizing > 0)
      return <span>{reviewCounts.categorizing.toLocaleString()} being categorized</span>;
    return <span>{ALL_CATEGORIZED}</span>;
  };

  const canWidenDates =
    Boolean(filters.date?.from || filters.date?.to) &&
    (Boolean(filters.search?.trim()) || countActiveFilters(filters) > 1);
  const emptyState = () => {
    if (onlyUncategorized)
      return (
        <StateBlock
          icon={<CircleCheck />}
          title={ALL_CATEGORIZED}
          detail='Every transaction has a category.'
        />
      );
    const noMatchesText = (
      <NoMatches
        size='page'
        searched={searched}
        help={
          query
            ? 'Try a merchant, note, date or exact amount.'
            : 'Try a different period or remove a filter.'
        }
        step={
          <>
            <Button variant='text' onClick={clearEverything}>
              {clearLabel}
            </Button>
            {canWidenDates && (
              <Button variant='text' onClick={() => clearAndFocusFilters(['date'])}>
                {filters.search?.trim() ? 'Search all dates' : 'Show all dates'}
              </Button>
            )}
          </>
        }
      />
    );
    if (!datesWithoutData.empty) return noMatchesText;
    return (
      <DatesWithoutData
        empty={datesWithoutData.empty}
        today={today}
        onDates={(date) => void navigate({search: (prev) => ({...prev, date})})}
        onAllDates={() => clearAndFocusFilters(['date'])}
      />
    );
  };

  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  const isLowAndWide = useLowAndWide();
  const filterChips = (
    <FilterChips
      chips={chips}
      settings={settings}
      onEdit={(facet, opener) => openLayer(opener, facet)}
      onSort={openSorting}
      onRemove={removeChip}
      onClear={clearChips}
      fallbackFocus={focusFilters}
    />
  );
  const searchLine = (
    <>
      <div
        ref={setToolbar}
        data-stands
        data-testid='transactions-toolbar'
        inert={picking || undefined}
        className={cn(
          'pinned-paper top-0 z-20 pt-2 pb-1 rises-once-scrolled short:top-auto',
          picking && '*:opacity-80',
        )}
      >
        <div className='flex items-center gap-2.25'>
          <LedgerSearch search={filters.search} />
          <Button
            ref={filtersButton}
            variant='field'
            aria-haspopup='dialog'
            data-active={filterCount > 0 ? '' : undefined}
            icon={<SlidersHorizontal />}
            onClick={(event) => openLayer(event.currentTarget)}
          >
            <span className='max-wide:sr-only'>
              Filters{filterCount > 0 ? ` · ${filterCount}` : ''}
            </span>
          </Button>
        </div>
        {!isLowAndWide && filterChips}
      </div>
      {isLowAndWide && (
        <div inert={picking || undefined} className={cn('-mt-1 pb-1', picking && '*:opacity-80')}>
          {filterChips}
        </div>
      )}
    </>
  );

  const header = (
    <header className='flex'>
      <TitleLine
        tools={
          !isEmpty && (
            <MoreMenu
              filters={filters}
              isEmpty={rows.length === 0}
              canSelect={isListCurrent}
              disabled={picking}
              onSelect={(from) => requestAnimationFrame(() => pickNone(from))}
              sort={sort}
              onSort={applySort}
              onOpenTags={organize.openTags}
              triggerRef={moreButton}
            />
          )
        }
      >
        <PageTitle ref={heading} tabIndex={-1} data-details-fallback>
          Transactions
        </PageTitle>
      </TitleLine>
    </header>
  );

  const byDay = sort.by === 'date';
  const withYear = !isWithinYear(filters.date, today);
  const list = () => {
    if (isPending || (rows.length === 0 && (!settled || datesWithoutData.isReading)))
      return (
        <div aria-busy>
          <span className='sr-only' role='status'>
            Loading transactions
          </span>
          {byDay ? (
            <GroupBones counts={ROWS_IN_A_DAY} cells />
          ) : (
            <DatedRowBones count={8} withYear={withYear} />
          )}
        </div>
      );
    if (rows.length === 0) return emptyState();
    return (
      <div
        className={cn(
          'pb-(--bar-room) transition-opacity duration-200 bar-room',
          pages.isPlaceholderData && 'opacity-50 delay-150',
        )}
        aria-busy={pages.isPlaceholderData || undefined}
      >
        <TransactionList
          transactions={rows}
          byDay={byDay}
          withYear={withYear}
          today={today}
          openId={transactionId}
          dayTotals={dayTotals}
          picking={{
            active: picking,
            isPicked: selection.isSelected,
            isLocked: isLocked || !isListCurrent,
            toggle: pick,
          }}
          onOpen={openTransaction}
        />
        {!pages.isPlaceholderData && (
          <ListEnd
            pages={pages}
            loaded={rows.length}
            noun={NOUN}
            bones={<NextRowBones after={rows} byDay={byDay} withYear={withYear} />}
            failure={
              pages.isFetchNextPageError && !wasToasted(pages.error)
                ? `Couldn't load more ${NOUN}.`
                : null
            }
          />
        )}
      </div>
    );
  };

  const bulkEditing = (
    <BulkEditing
      isPicking={picking}
      picks={picks}
      save={bulk}
      sheet={bulkSheet}
      onSheet={setBulkSheet}
      onAll={selection.selectAllMatching}
      onNone={endPicking}
      onEnd={endPicking}
      onTooMany={sayTooMany}
      cancelRef={cancelPicking}
    />
  );

  const missingAmounts = !wide &&
    isFiltered &&
    filters.baseAmount !== 'MISSING' &&
    (settled || isError) &&
    totals &&
    !totalsPlaceholder && (
      <div inert={picking || undefined} className={cn(picking && 'opacity-80')}>
        <MissingAmountsAtEnd {...missingAmountsOf(totals)} />
      </div>
    );

  const emptyMessage =
    state.is === 'firstFetch' ? (
      <FirstFetchMessage page='transactions' connections={state.connections} />
    ) : (
      <AddFirstData page='transactions' />
    );
  const main = () => {
    if (failure)
      return (
        <>
          {header}
          {searchLine}
          {bulkEditing}
          <FailedLoad size='page' title={LOAD_FAILED} failure={failure}>
            {isFiltered && (
              <Button variant='text' onClick={clearEverything}>
                {clearLabel}
              </Button>
            )}
          </FailedLoad>
          {missingAmounts}
        </>
      );
    if (state.is === 'failed' || state.is === 'offline')
      return (
        <>
          {header}
          <FailedLoad size='page' title={LOAD_FAILED} failure={state.failure} />
        </>
      );
    if (state.is === 'bankFailed')
      return (
        <>
          {header}
          <LoneMessage>
            <FirstFetchFailedMessage page='transactions' connections={state.connections} />
          </LoneMessage>
        </>
      );
    if (isAlone)
      return (
        <>
          {header}
          <LoneMessage>{emptyMessage}</LoneMessage>
        </>
      );
    if (isEmpty)
      return (
        <>
          {header}
          <MessageAbove>{emptyMessage}</MessageAbove>
          <Outline>
            {searchLine}
            <ListMeta failed={COUNTS_FAILED}>{null}</ListMeta>
            <GroupBones counts={ROWS_IN_A_DAY} cells />
          </Outline>
        </>
      );
    return (
      <>
        {header}
        <MessagePlace className='pt-2'>
          {recalculating && <RecalculatingTotals currency={state.currency} />}
        </MessagePlace>
        <div className={cn('contents', !currency.isCurrencyKnown && 'only-bones')}>
          {searchLine}
          <GroupTop below={toolbar}>
            <ListMeta
              inactive={picking}
              failed={isFiltered ? TOTALS_FAILED : COUNTS_FAILED}
              hasSummary={isFiltered}
              action={categorize}
            >
              {metaStart()}
            </ListMeta>
            {(note ?? noteRoom) && (
              <WaitingNote
                note={note}
                room={noteRoom}
                onShow={filters.waiting ? undefined : showWaiting}
                onClose={closeNote}
              />
            )}
            {bulkEditing}
            {list()}
            {missingAmounts}
          </GroupTop>
        </div>
      </>
    );
  };

  const isUnanswered = state.is === 'failed' || state.is === 'offline' || state.is === 'bankFailed';
  const viewTotals = (
    <ViewTotals
      inactive={picking}
      recalculating={recalculating}
      totals={totalsFailure || isEmpty ? undefined : totals}
      loading={!totals && !totalsFailure && !isEmpty}
      settling={totalsPlaceholder}
      filters={filters}
      onFlow={showFlow}
    />
  );
  const totalsSide =
    !transactionId &&
    !isError &&
    !isUnanswered &&
    !isAlone &&
    (isEmpty ? <Outline>{viewTotals}</Outline> : !noMatches && viewTotals);
  const sideLabel = () => {
    if (transactionId) return 'Transaction details';
    return isEmpty ? null : 'In this view';
  };
  const side = wide && (transactionId || totalsSide) && (
    <>
      <div
        ref={setDetailsHost}
        data-testid='bank-transaction-inspector'
        className={
          transactionId
            ? 'flex max-h-side-height min-h-0 flex-1 flex-col has-data-fills:h-side-height has-data-fills:flex-none'
            : 'hidden'
        }
      />
      {totalsSide}
    </>
  );

  return (
    <>
      <p role='status' className='sr-only'>
        <span key={announced.view}>{announced.text}</span>
      </p>
      <p role='status' className='sr-only'>
        {hasPicked && !picking && 'Selection ended'}
      </p>
      <PageFrame className='mb-6'>
        <PageColumns main={main()} side={side || undefined} sideLabel={sideLabel()} />
      </PageFrame>
      <FiltersLayer
        key={layer.run}
        open={layer.open}
        direct={layer.direct}
        opener={layer.opener}
        returnTo={() => chipOrFilters(layer.opener)}
        filters={filters}
        today={today}
        onApply={applyLayer}
        onClose={closeLayer}
      />
      <Layer
        open={sorting.open}
        title={SORT_BY}
        opener={sorting.opener}
        returnTo={() => chipOrFilters(sorting.opener)}
        onClose={() => setSorting((current) => ({...current, open: false}))}
      >
        <SortPane sort={sort} onChange={applySort} />
      </Layer>
      <TransactionDetails
        transactionId={transactionId}
        panel={detailsHost}
        opener={detailsOpener}
        onClose={() => closeTransaction(false)}
        onOpenTransaction={(id) => openTransaction(id, null)}
      />
      <Organize search={searchParams} opener={() => moreButton.current} />
      <Categorize
        open={Boolean(searchParams.oneByOne)}
        list={categorizeList}
        opener={() =>
          (!hasNoneLeft && categorizeButton.current ? categorizeButton : heading).current
        }
        onClose={() =>
          router.history.location.state.oneByOneOpened
            ? router.history.back()
            : void navigate({search: (prev) => ({...prev, oneByOne: undefined}), replace: true})
        }
      />
    </>
  );
}

function emptyResult(state: PageState) {
  switch (state.is) {
    case 'bankFailed':
      return firstFetchFailure(state.connections);
    case 'firstFetch':
    case 'failed':
    case 'offline':
      return '';
    case 'unread':
    case 'asking':
    case 'recalculating':
    case 'nothing':
    case 'allHidden':
    case 'data':
      return NOTHING_YET;
  }
}

function MoreMenu({
  filters,
  isEmpty,
  canSelect,
  disabled,
  onSelect,
  sort,
  onSort,
  onOpenTags,
  triggerRef,
}: {
  filters: BankTransactionSearchParams;
  isEmpty: boolean;
  canSelect: boolean;
  disabled: boolean;
  onSelect: (opener: HTMLElement | null) => void;
  sort: Sort;
  onSort: (sort: Sort) => void;
  onOpenTags: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const [sorts, setSorts] = useState(false);
  const exportView = useExportView();
  const lastBulkEdit = useMenuUndo();
  const online = useIsOnline();
  return (
    <StepMenu
      title='Transactions'
      onOpenChange={(open) => {
        if (open) setSorts(false);
      }}
      step={
        sorts
          ? {
              title: SORT_BY,
              content: (close) => (
                <SortPane
                  sort={sort}
                  onChange={(next) => {
                    close();
                    onSort(next);
                  }}
                />
              ),
              onBack: () => setSorts(false),
            }
          : null
      }
      trigger={<IconButton ref={triggerRef} label='More' icon={<Ellipsis />} disabled={disabled} />}
    >
      {lastBulkEdit && (
        <MenuItem
          icon={<Undo2 />}
          disabled={lastBulkEdit.isUndoing}
          reason={online ? undefined : offlineReason('undo')}
          onSelect={lastBulkEdit.undo}
        >
          {UNDO_LAST_BULK_EDIT}
        </MenuItem>
      )}
      <MenuItem
        icon={<ArrowDownUp />}
        value={sortLabel(sort)}
        opensStep
        onSelect={() => setSorts(true)}
      >
        {SORT_BY}
      </MenuItem>
      <MenuItem
        icon={<ListChecks />}
        disabled={isEmpty || !canSelect}
        onSelect={() => onSelect(triggerRef.current)}
      >
        Select transactions
      </MenuItem>
      <MenuItem
        icon={<Download />}
        disabled={isEmpty || exportView.isPending}
        onSelect={() => exportView.mutate(filters)}
      >
        Export this view
      </MenuItem>
      <MenuItem icon={<Tag />} onSelect={onOpenTags}>
        Tags
      </MenuItem>
    </StepMenu>
  );
}

function countOtherFilters(filters: BankTransactionSearchParams) {
  return (
    BANK_TRANSACTION_FILTER_KEYS.filter(
      (key) => key !== 'uncategorized' && key !== 'search' && isFilterSet(filters[key]),
    ).length + (filters.search?.trim() ? 1 : 0)
  );
}

const LedgerSearch = memo(function LedgerSearch({search}: {search: string | undefined}) {
  const navigate = useNavigate({from: '/transactions/'});
  const [input, setInput] = useEntryDraft(search || '');
  const isNextLoading = useIsNextLoading();
  const [shownSearch, setShownSearch] = useState(search);
  if (search !== shownSearch) {
    setShownSearch(search);
    setInput(search || '');
  }
  const settled = useDebouncedValue(input);
  useEffect(() => {
    const next = settled.trim() || undefined;
    if (isNextLoading() || settled !== input || next === search) return;
    void navigate({search: (prev) => ({...prev, search: next})});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isNextLoading is a new function each render
  }, [search, navigate, input, settled]);
  const field = useRef<HTMLInputElement>(null);
  const clear = () => {
    setInput('');
    void navigate({search: (prev) => ({...prev, search: undefined})});
  };

  return (
    <div className='min-w-0 flex-1'>
      <SearchField
        ref={field}
        label='Search transactions'
        value={input}
        maxLength={BANK_TRANSACTION_SEARCH_MAX_LENGTH}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !input) return;
          event.preventDefault();
          clear();
        }}
        onClear={
          input
            ? () => {
                clear();
                field.current!.focus();
              }
            : undefined
        }
        data-testid='bank-transactions-search'
      />
    </div>
  );
});
