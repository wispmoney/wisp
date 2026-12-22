import {Link, useNavigate, useRouter} from '@tanstack/react-router';
import {
  BANK_TRANSACTION_BULK_MAX_IDS,
  BANK_TRANSACTION_SEARCH_MAX_LENGTH,
  type BankTransactionBulkSelection,
  type BankTransactionCategory,
  type Tag,
} from '@wisp/contracts';
import {
  ChevronDown,
  CircleCheck,
  Download,
  Ellipsis,
  FileUp,
  Layers,
  ListChecks,
  ReceiptText,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {type ReactNode, useEffect, useEffectEvent, useRef, useState} from 'react';
import {toast} from 'sonner';

import {ACTION_LINK} from '@/components/core/action-link';
import {Button} from '@/components/core/button';
import {Card} from '@/components/core/card';
import {EmptyState} from '@/components/core/empty-state';
import {SearchField} from '@/components/core/field';
import {IconButton} from '@/components/core/icon-button';
import {ListEnd} from '@/components/core/list-end';
import {Menu, MenuItem} from '@/components/core/menu';
import {PageColumns} from '@/components/core/page-columns';
import {RowBones} from '@/components/core/row-bones';
import {useWide} from '@/components/core/use-wide';
import {PhoneFrameBottom} from '@/components/shared/layout/phone-frame';
import {describeFailure} from '@/components/shared/load-failure';
import {LoadingBar} from '@/components/shared/loading-bar';
import {SelectionDock, SelectionLine} from '@/components/shared/selection-dock';
import {Drawer, DrawerContent, DrawerDescription, DrawerTitle} from '@/components/ui/drawer';
import {TooltipProvider} from '@/components/ui/tooltip';
import {useAddData} from '@/features/add-data/use-add-data';
import {toBankTransactionFilter} from '@/features/banking/api/bank-transaction-filter-params';
import {useBankTransactionLedger} from '@/features/banking/api/use-bank-transaction-ledger';
import {usePreviewBulkCategory} from '@/features/banking/api/use-bulk-category';
import {
  NO_CHANGES,
  toastSaveFailure,
  useSettleOnReconnect,
} from '@/features/banking/api/use-correction-attempt';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useHasNoBankAccounts} from '@/features/banking/api/use-has-no-bank-accounts';
import {useUpdateBulkLeftOutOfTotals} from '@/features/banking/api/use-left-out-of-totals';
import {tagSaveFailure, useBulkTag, useCreateTag} from '@/features/banking/api/use-notes-and-tags';
import {
  BulkCategoryAction,
  BulkLeftOutAction,
  BulkTagAction,
} from '@/features/banking/components/bank-transaction-bulk-actions';
import {
  type BulkCategoryDraft,
  BulkCategoryStep,
} from '@/features/banking/components/bank-transaction-bulk-category-step';
import {CategorizeOneByOne} from '@/features/banking/components/categorize-one-by-one';
import {
  BANK_TRANSACTION_FILTER_KEYS,
  type BankTransactionSearchParams,
} from '@/features/banking/types/bank-transaction';
import {
  useDismissWaitingNote,
  useWaitingNoteDismissed,
} from '@/features/banking/use-waiting-note-dismissed';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {isDefaultSort, sortLabel} from '@/features/banking/utils/bank-transaction-sort';
import {countActiveFilters, isFilterSet} from '@/features/banking/utils/drill-filters';
import {formatWaitingMeanwhile, formatWaitingNote} from '@/features/banking/utils/formatters';
import {useSettingsView} from '@/features/settings/utils/settings-address';
import {TEXT_LINK} from '@/features/support/constants';
import {
  dateLabel,
  useBankTransactionFilterLabels,
} from '@/hooks/use-bank-transaction-filter-labels';
import {useBankTransactionInspector} from '@/hooks/use-bank-transaction-inspector';
import {useDebouncedValue} from '@/hooks/use-debounced-value';
import {useLocalDate} from '@/hooks/use-local-date';
import {useRowSelection} from '@/hooks/use-row-selection';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';
import {pickedRowsTotal} from '@/utils/picked-rows-total';
import {savedDataStatus} from '@/utils/query-status';

import {useExportView} from '../hooks/use-export-view';
import {type Chip, chipsOf} from '../utils/chips';
import type {Facet} from '../utils/facets';
import {TransactionDetails} from './details/transaction-details';
import {FilterChips} from './filter-chips';
import {FiltersLayer} from './filters-layer';
import {TransactionList} from './transaction-list';
import {MetaSummary, MissingAmounts, ViewTotals} from './view-summary';

declare module '@tanstack/react-router' {
  interface HistoryState {
    oneByOneOpened?: boolean;
  }
}

const PAGE_SIZE = 50;
const NOUN = 'transactions';

type Layer = {open: boolean; run: number; direct?: Facet; opener: HTMLElement | null};

const DAY_GROUPS_OFF = [
  'search',
  'merchantGroup',
  'categories',
  'tagIds',
  'uncategorized',
  'waiting',
] as const;

export function TransactionsPage({searchParams}: {searchParams: BankTransactionSearchParams}) {
  const navigate = useNavigate({from: '/transactions/'});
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
    totalsFailed,
    dayTotals,
    isFiltered,
    filters,
    sort,
  } = useBankTransactionLedger(searchParams);
  const rows = [...new Map(transactions.map((row) => [row.id, row])).values()];
  const labels = useBankTransactionFilterLabels(filters, today);
  const {reviewCounts} = useGetBankTransactionReviewCounts();
  const uncategorized = reviewCounts?.uncategorized ?? 0;
  const waitingClosed = useWaitingNoteDismissed(reviewCounts);
  const dismissWaitingNote = useDismissWaitingNote();

  const selection = useRowSelection(
    rows.map(({id}) => id),
    JSON.stringify({filters, sort}),
  );
  const picked = selection.allMatching ? total : selection.selectedIds.length;
  const tooMany = !selection.allMatching && picked > BANK_TRANSACTION_BULK_MAX_IDS;
  const [selectMode, setSelectMode] = useState(false);
  const picking = selectMode || picked > 0;
  const [bulkDraft, setBulkDraft] = useState<(BulkCategoryDraft & {choice: string}) | null>(null);
  const {previewBulkCategory, isPending: isCheckingBulk} = usePreviewBulkCategory();
  const endSelection = () => {
    selection.clear();
    setSelectMode(false);
    setBulkDraft(null);
  };
  const latestChoice = useRef(selection.choice);
  useEffect(() => {
    latestChoice.current = selection.choice;
  });
  const endSavedSelection = () => {
    if (latestChoice.current === selection.choice) endSelection();
  };
  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!picking || transactionId) return;
    if (
      event.target instanceof Element &&
      event.target.closest('input, textarea, [contenteditable]')
    )
      return;
    endSelection();
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => onEscape(event);
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  const selectedTotal = () => {
    if (selection.allMatching || picked === 0) return null;
    const sum = pickedRowsTotal(
      rows.filter((row) => selection.isSelected(row.id)),
      totals?.baseCurrency,
    );
    return sum && formatCurrency(sum.amount, sum.currency);
  };
  const selectMore = () => {
    if (selection.allMatching) return null;
    if (!selection.allSelected) {
      const shown = rows.length;
      const label = total > shown ? `Select ${shown} shown` : `Select all ${shown}`;
      return {label: wide ? label : 'Select all', onSelect: selection.toggleAll};
    }
    if (total <= rows.length) return null;
    return {
      label: wide ? `Select all ${total}` : `All ${total}`,
      onSelect: selection.selectAllMatching,
    };
  };
  const activeDraft = bulkDraft?.choice === selection.choice ? bulkDraft : null;
  const dockCount = activeDraft ? activeDraft.preview.selected : picked;
  if (bulkDraft && !activeDraft) setBulkDraft(null);
  const selectionSummary = {
    label: summaryLabel(selection.allMatching, dockCount),
    detail: tooMany ? `Up to ${BANK_TRANSACTION_BULK_MAX_IDS} at once` : selectedTotal(),
    selectMore: selectMore(),
  };
  const bulkSelection = (): BankTransactionBulkSelection =>
    selection.allMatching
      ? {filter: toBankTransactionFilter(filters)}
      : {transactionIds: selection.selectedIds};
  const pickBulkCategory = (category: BankTransactionCategory) => {
    const picks = bulkSelection();
    previewBulkCategory(
      {...picks, category},
      {
        onSuccess: (preview) =>
          setBulkDraft({selection: picks, category, preview, choice: selection.choice}),
        onError: (error) => {
          if (!wasToasted(error)) {
            toast.error("Couldn't check the other transactions. Nothing was saved. Try again.");
          }
        },
      },
    );
  };
  const attemptScreen = {
    personsChoice: JSON.stringify([selection.choice, transactionId]),
    rowsCoveredNow: picked,
    isControlShown: picked > 0 && !transactionId,
  };
  const bulkLeftOut = useUpdateBulkLeftOutOfTotals(attemptScreen);
  const leftOutIds = new Set(rows.filter((row) => row.leftOutOfTotals).map(({id}) => id));
  const pickedAreLeftOut = selection.allMatching
    ? rows.length > 0 && rows.every((row) => row.leftOutOfTotals)
    : picked > 0 && selection.selectedIds.every((id) => leftOutIds.has(id));
  const allLeftOut = bulkLeftOut.unconfirmed
    ? !bulkLeftOut.unconfirmed.leftOutOfTotals
    : pickedAreLeftOut;
  const applyLeftOut = async (
    leftOutOfTotals: boolean,
    sent = bulkLeftOut.save({...bulkSelection(), leftOutOfTotals}),
  ) => {
    try {
      const {updated} = await sent;
      const outcome = leftOutOfTotals ? 'left out of totals' : 'counted in totals again';
      toast.success(updated > 0 ? `${updated} ${outcome}` : NO_CHANGES);
      endSavedSelection();
    } catch (error) {
      if (!wasToasted(error))
        toastSaveFailure(error, "Couldn't change what counts in totals. Try again.");
    }
  };
  useSettleOnReconnect(
    bulkLeftOut.unconfirmed,
    (attempt) => void applyLeftOut(attempt.leftOutOfTotals, bulkLeftOut.repeat(attempt)),
  );
  const bulkTag = useBulkTag(attemptScreen);
  const sentTag = useRef<Tag>(null);
  const {createTag, isPending: isCreatingTag} = useCreateTag();
  const applyTag = async (tag: Tag, sent = bulkTag.save({...bulkSelection(), tagId: tag.id})) => {
    sentTag.current = tag;
    try {
      const {updated} = await sent;
      toast.success(updated > 0 ? `Tagged ${updated} with ${tag.name}` : NO_CHANGES);
      endSavedSelection();
    } catch (error) {
      if (!wasToasted(error)) toastSaveFailure(error, "Couldn't add the tag. Try again.");
    }
  };
  useSettleOnReconnect(
    bulkTag.unconfirmed,
    (attempt) => void applyTag(sentTag.current!, bulkTag.repeat(attempt)),
  );
  const createAndApplyTag = async (name: string) => {
    try {
      await applyTag(await createTag({name}));
    } catch (error) {
      const failure = tagSaveFailure(error, "Couldn't create the tag. Try again.");
      if (failure) toast.error(failure);
    }
  };
  const bulkStep = activeDraft && (
    <BulkCategoryStep
      draft={activeDraft}
      onDone={endSavedSelection}
      onCancel={() => setBulkDraft(null)}
    />
  );

  const [layer, setLayer] = useState<Layer>({open: false, run: 0, opener: null});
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
  const removeChip = (key: Chip['key']) => clearKeys([key]);
  const chipKeys = BANK_TRANSACTION_FILTER_KEYS.filter((key) => key !== 'search' && key !== 'date');
  const clearChips = () => void clearKeys([...chipKeys, 'sort']);
  const filterCount = chipKeys.filter((key) => isFilterSet(filters[key])).length;
  const clearEverything = () => void clearKeys([...BANK_TRANSACTION_FILTER_KEYS, 'sort']);
  const clearLabel = filters.search?.trim() ? 'Clear search and filters' : 'Clear filters';
  const chips = chipsOf(
    labels.filter(({key}) => key !== 'date'),
    isDefaultSort(sort) ? null : sortLabel(sort),
  );
  const applyLayer: Parameters<typeof FiltersLayer>[0]['onApply'] = (next, order) => {
    closeLayer();
    void navigate({
      search: (prev) => ({
        ...prev,
        ...Object.fromEntries(BANK_TRANSACTION_FILTER_KEYS.map((key) => [key, undefined])),
        ...next,
        search: prev.search,
        sort: isDefaultSort(order) ? undefined : order,
      }),
    });
  };
  const showFlow = (cashFlow: 'SPENDING' | 'INCOME') =>
    void navigate({search: (prev) => ({...prev, cashFlows: [cashFlow]})});

  const showWaiting = () =>
    void navigate({search: (prev) => ({...prev, uncategorized: undefined, waiting: true})});
  const showUncategorized = () =>
    void navigate({search: (prev) => ({...prev, waiting: undefined, uncategorized: true})});

  const status = savedDataStatus(pages);
  const isPending = status.isPending;
  const isError = status.isError && pages.data === undefined;
  const knownEmpty = useHasNoBankAccounts() && isPending && !isFiltered;
  const isEmpty =
    knownEmpty ||
    (!isPending && !isError && !pages.isPlaceholderData && total === 0 && !isFiltered);
  const settled = !pages.isPlaceholderData && !isPending;
  const noMatches = settled && rows.length === 0;
  const onlyUncategorized = Boolean(filters.uncategorized) && countOtherFilters(filters) === 0;
  const byDay = sort.by === 'date' && !DAY_GROUPS_OFF.some((key) => isFilterSet(filters[key]));
  const scope =
    filters.date?.from || filters.date?.to ? dateLabel(filters.date, today) : 'All time';

  const categorizeList = filters.waiting ? 'waiting' : 'uncategorized';
  const toCategorize = filters.waiting ? (reviewCounts?.waiting ?? 0) : uncategorized;
  const categorize = (filters.uncategorized || filters.waiting) && toCategorize > 0 && (
    <Button
      variant='text'
      icon={<Layers />}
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
    if (isFiltered)
      return totals && !totalsFailed && !totalsPlaceholder && settled && !noMatches ? (
        <MetaSummary totals={totals} cashFlows={filters.cashFlows} />
      ) : null;
    if (uncategorized > 0)
      return (
        <Button variant='text' onClick={showUncategorized}>
          {uncategorized.toLocaleString()} uncategorized
        </Button>
      );
    if (!reviewCounts) return null;
    if (reviewCounts.categorizing > 0)
      return <span>{reviewCounts.categorizing.toLocaleString()} categorizing</span>;
    return reviewCounts.waiting > 0 ? null : <span>All categorized</span>;
  };

  const canWidenDates =
    Boolean(filters.date?.from || filters.date?.to) &&
    (Boolean(filters.search?.trim()) || countActiveFilters(filters) > 1);
  const emptyState = () => {
    if (onlyUncategorized)
      return (
        <EmptyState
          icon={<CircleCheck />}
          title='All categorized'
          detail='Every transaction has a category.'
        />
      );
    return (
      <EmptyState
        icon={<Search />}
        title='No matches'
        detail={
          filters.search?.trim()
            ? 'Try a merchant, note or exact amount.'
            : 'Try a different period or remove a filter.'
        }
        action={
          <span className='flex flex-wrap justify-center gap-x-6'>
            <Button variant='text' onClick={clearEverything}>
              {clearLabel}
            </Button>
            {canWidenDates && (
              <Button variant='text' onClick={() => void clearKeys(['date'])}>
                {filters.search?.trim() ? 'Search all dates' : 'Show all dates'}
              </Button>
            )}
          </span>
        }
      />
    );
  };

  const groupTop = useRef<HTMLDivElement>(null);
  const searchLine = (
    <div
      ref={groupTop}
      data-testid='transactions-toolbar'
      className='sticky top-0 z-20 -mx-edge bg-paper px-edge pt-2 pb-1 wide:mx-0 wide:px-0'
    >
      {!wide && picking ? (
        <SelectionLine summary={selectionSummary} onDone={endSelection} />
      ) : (
        <div className='flex items-center gap-2.25'>
          <LedgerSearch search={filters.search} />
          <Button
            ref={filtersButton}
            variant='field'
            aria-haspopup='dialog'
            data-active={chips.length > 0 || filters.date ? '' : undefined}
            icon={<SlidersHorizontal />}
            onClick={(event) => openLayer(event.currentTarget)}
          >
            <span className='max-wide:sr-only'>
              Filters{filterCount > 0 ? ` · ${filterCount}` : ''}
            </span>
          </Button>
        </div>
      )}
      <FilterChips
        chips={chips}
        onEdit={(facet, opener) => openLayer(opener, facet)}
        onRemove={removeChip}
        onClear={clearChips}
        fallbackFocus={() => filtersButton.current?.focus()}
      />
    </div>
  );

  const header = (
    <header className='flex flex-wrap items-center justify-between gap-x-3 pt-6 wide:pt-8'>
      <h1
        tabIndex={-1}
        data-details-fallback
        className='pt-display-top font-display text-title text-ink outline-none'
      >
        Transactions
      </h1>
      <div className='ml-auto flex items-center gap-1'>
        <button
          type='button'
          aria-haspopup='dialog'
          aria-label={`Dates: ${scope}`}
          onClick={(event) => openLayer(event.currentTarget, 'date')}
          className='hit-area -mx-1 inline-flex min-h-touch items-center gap-0.75 rounded-focus px-1 font-text text-scope text-ink-soft hover:text-action wide:min-h-control'
        >
          {scope}
          <ChevronDown aria-hidden className='size-4 icon-stroke' />
        </button>
        <MoreMenu filters={filters} onSelect={() => setSelectMode(true)} />
      </div>
    </header>
  );

  const list = () => {
    if (isPending)
      return (
        <div aria-busy className='pt-2'>
          <span className='sr-only' role='status'>
            Loading transactions
          </span>
          <RowBones count={8} />
        </div>
      );
    if (rows.length === 0 && settled) return emptyState();
    return (
      <div
        className={cn(
          'transition-opacity duration-200',
          pages.isPlaceholderData && 'opacity-50 delay-150',
        )}
        aria-busy={pages.isPlaceholderData || undefined}
      >
        <TransactionList
          transactions={rows}
          byDay={byDay}
          today={today}
          openId={transactionId}
          dayTotals={dayTotals}
          picking={{
            active: picking,
            isPicked: selection.isSelected,
            toggle: (id, options) => {
              setSelectMode(true);
              selection.toggle(id, options);
            },
          }}
          onOpen={openTransaction}
        />
        {!pages.isPlaceholderData && (
          <ListEnd
            pages={pages}
            loaded={rows.length}
            total={total}
            pageSize={PAGE_SIZE}
            noun={NOUN}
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

  const main = () => {
    if (isError)
      return (
        <>
          {header}
          {searchLine}
          <LoadFailed
            error={pages.error}
            onRetry={() => pages.refetch()}
            clear={isFiltered ? {label: clearLabel, onClick: clearEverything} : undefined}
          />
        </>
      );
    if (isEmpty)
      return (
        <>
          {header}
          <NoTransactionsYet />
        </>
      );
    return (
      <>
        {header}
        {searchLine}
        <div className='flex min-h-meta flex-wrap items-center gap-x-3 font-text text-meta text-ink-quiet'>
          {metaStart()}
          {isFiltered &&
            totals &&
            !totalsPlaceholder &&
            filters.baseAmount !== 'MISSING' &&
            !wide && <MissingAmounts totals={totals} />}
          {categorize}
          {!picking && rows.length > 0 && (
            <Button
              variant='text'
              className='mr-0 ml-auto pr-0'
              icon={<ListChecks />}
              onClick={() => setSelectMode(true)}
            >
              Select
            </Button>
          )}
        </div>
        {!filters.uncategorized && reviewCounts?.waitingUntil && !waitingClosed && (
          <Card
            data-testid='waiting-note'
            className='mb-2'
            title={`${formatWaitingNote(reviewCounts.waiting, reviewCounts.waitingUntil)}.`}
            detail={
              <>
                {formatWaitingMeanwhile(reviewCounts.waiting)}.{' '}
                <Link to='/settings/categories' className={TEXT_LINK}>
                  AI allowance
                </Link>
              </>
            }
            action={
              <span className='flex items-center gap-1'>
                {!filters.waiting && (
                  <Button variant='soft' onClick={showWaiting}>
                    Show
                  </Button>
                )}
                <IconButton
                  label='Close'
                  icon={<X />}
                  onClick={() =>
                    dismissWaitingNote(reviewCounts.waitingLast ?? reviewCounts.waitingUntil!)
                  }
                />
              </span>
            }
          />
        )}
        <GroupTop of={groupTop}>{list()}</GroupTop>
        <PhoneFrameBottom>
          {dockCount > 0 && (
            <SelectionDock
              aria-label='Selected transactions'
              summary={selectionSummary}
              onClear={endSelection}
              className='z-20 md:sticky md:bottom-0'
              data-testid='bank-transaction-bulk-bar'
            >
              <BulkCategoryAction
                count={picked}
                tooMany={tooMany}
                sheet={!wide}
                isChecking={isCheckingBulk}
                onPick={pickBulkCategory}
                step={wide ? bulkStep : undefined}
                onStepClose={() => setBulkDraft(null)}
              />
              <BulkLeftOutAction
                tooMany={tooMany}
                allLeftOut={allLeftOut}
                isSaving={bulkLeftOut.isPending}
                onApply={(leftOutOfTotals) => void applyLeftOut(leftOutOfTotals)}
              />
              <BulkTagAction
                count={picked}
                tooMany={tooMany}
                sheet={!wide}
                isSaving={bulkTag.isPending || isCreatingTag}
                onPick={(tag) => void applyTag(tag)}
                onCreate={(name) => void createAndApplyTag(name)}
              />
            </SelectionDock>
          )}
        </PhoneFrameBottom>
      </>
    );
  };

  const totalsSide = !transactionId && !isEmpty && !isError && !noMatches && (
    <ViewTotals
      totals={totalsFailed ? undefined : totals}
      settling={totalsPlaceholder}
      filters={filters}
      sortLabel={sortLabel(sort)}
      onSort={(opener) => openLayer(opener, 'sort')}
      onFlow={showFlow}
    />
  );
  const side = wide && (
    <>
      <div
        ref={setDetailsHost}
        data-testid='bank-transaction-inspector'
        className={transactionId ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}
      />
      {totalsSide}
    </>
  );

  return (
    <TooltipProvider delayDuration={300}>
      <LoadingBar isPending={pages.isPlaceholderData} />
      <PageColumns
        main={main()}
        side={side || undefined}
        sideLabel={transactionId ? 'Transaction details' : 'In this view'}
      />
      <FiltersLayer
        key={layer.run}
        open={layer.open}
        direct={layer.direct}
        opener={layer.opener}
        filters={filters}
        sort={sort}
        today={today}
        onApply={applyLayer}
        onClose={closeLayer}
      />
      <TransactionDetails
        transactionId={transactionId}
        panel={detailsHost}
        opener={detailsOpener}
        onClose={() => closeTransaction(false)}
        onOpenTransaction={(id) => openTransaction(id, null)}
      />
      {!wide && (
        <Drawer open={Boolean(bulkStep)} onOpenChange={(open) => !open && setBulkDraft(null)}>
          <DrawerContent className='max-h-[90dvh] gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)]'>
            <DrawerTitle className='sr-only'>Change category</DrawerTitle>
            <DrawerDescription className='sr-only'>
              Change only the selected transactions, or every transaction from their payees
            </DrawerDescription>
            {bulkStep}
          </DrawerContent>
        </Drawer>
      )}
      {searchParams.oneByOne && (
        <CategorizeOneByOne
          list={categorizeList}
          onClose={() =>
            router.history.location.state.oneByOneOpened
              ? router.history.back()
              : void navigate({search: (prev) => ({...prev, oneByOne: undefined}), replace: true})
          }
        />
      )}
    </TooltipProvider>
  );
}

function GroupTop({
  of,
  children,
}: {
  of: React.RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const [top, setTop] = useState(0);
  useEffect(() => {
    const line = of.current;
    if (!line) return;
    const observer = new ResizeObserver(() => setTop(line.offsetHeight));
    observer.observe(line);
    return () => observer.disconnect();
  }, [of]);
  return <div style={{'--group-top': `${top}px`} as React.CSSProperties}>{children}</div>;
}

function MoreMenu({
  filters,
  onSelect,
}: {
  filters: BankTransactionSearchParams;
  onSelect: () => void;
}) {
  const exportView = useExportView();
  return (
    <Menu title='Transactions' trigger={<IconButton label='More' icon={<Ellipsis />} />}>
      <MenuItem icon={<ListChecks />} onSelect={onSelect}>
        Select
      </MenuItem>
      <MenuItem
        icon={<Download />}
        disabled={exportView.isPending}
        onSelect={() => exportView.mutate(filters)}
      >
        Export this view
      </MenuItem>
    </Menu>
  );
}

function LoadFailed({
  error,
  onRetry,
  clear,
}: {
  error: unknown;
  onRetry: () => Promise<unknown>;
  clear?: {label: string; onClick: () => void};
}) {
  const failure = describeFailure(error);
  const Icon = failure.icon;
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <div role='alert'>
      <EmptyState
        icon={<Icon />}
        title={failure.offline ? "You're offline" : "Couldn't load transactions"}
        detail={failure.description}
        action={
          <span className='flex flex-wrap justify-center gap-x-6'>
            <Button
              variant='text'
              busy={retrying}
              busyLabel='Trying again…'
              onClick={() => void retry()}
            >
              Try again
            </Button>
            {clear && (
              <Button variant='text' onClick={clear.onClick}>
                {clear.label}
              </Button>
            )}
          </span>
        }
      />
    </div>
  );
}

function NoTransactionsYet() {
  const {bankSync, importOn, openImport} = useAddData();
  const {bankConnections} = useGetAllBankConnections();
  const needsBank = bankSync && bankConnections?.filter(isConnectedBank).length === 0;
  const detail = () => {
    if (!bankSync)
      return 'Import a statement file from your bank and its transactions appear here.';
    return needsBank
      ? 'Connect a bank and its transactions appear here after the first sync.'
      : 'They appear here once your banks finish their first sync.';
  };
  const action = () => {
    if (!bankSync && importOn)
      return (
        <Button variant='text' icon={<FileUp />} onClick={openImport}>
          Import a file
        </Button>
      );
    if (needsBank)
      return (
        <Link to='/accounts' className={ACTION_LINK}>
          Connect a bank
        </Link>
      );
    return undefined;
  };
  return (
    <EmptyState
      icon={<ReceiptText />}
      title='No transactions yet'
      detail={detail()}
      action={action()}
    />
  );
}

function summaryLabel(allMatching: boolean, picked: number) {
  if (picked === 0) return 'Select transactions';
  return allMatching ? `All ${picked} selected` : `${picked} selected`;
}

function countOtherFilters(filters: BankTransactionSearchParams) {
  return (
    BANK_TRANSACTION_FILTER_KEYS.filter(
      (key) => key !== 'uncategorized' && key !== 'search' && isFilterSet(filters[key]),
    ).length + (filters.search?.trim() ? 1 : 0)
  );
}

function LedgerSearch({search}: {search: string | undefined}) {
  const navigate = useNavigate({from: '/transactions/'});
  const [input, setInput] = useState(search || '');
  const [shownSearch, setShownSearch] = useState(search);
  if (search !== shownSearch) {
    setShownSearch(search);
    setInput(search || '');
  }
  const settled = useDebouncedValue(input);
  const settingsOpen = useSettingsView() !== undefined;
  useEffect(() => {
    const next = settled.trim() || undefined;
    if (settingsOpen || settled !== input || next === search) return;
    void navigate({search: (prev) => ({...prev, search: next})});
  }, [search, navigate, input, settled, settingsOpen]);

  return (
    <div className='min-w-0 flex-1'>
      <SearchField
        label='Search transactions'
        value={input}
        maxLength={BANK_TRANSACTION_SEARCH_MAX_LENGTH}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !input) return;
          event.preventDefault();
          setInput('');
          void navigate({search: (prev) => ({...prev, search: undefined})});
        }}
        data-testid='bank-transactions-search'
      />
    </div>
  );
}
