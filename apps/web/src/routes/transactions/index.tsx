import {
  Link,
  createFileRoute,
  stripSearchParams,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';
import {
  BANK_TRANSACTION_BULK_MAX_IDS,
  BANK_TRANSACTION_SEARCH_MAX_LENGTH,
  type BankTransactionBulkSelection,
  BankTransactionCategory,
  type Tag,
} from '@wisp/contracts';
import {parseISO} from 'date-fns';
import {ChevronLeft, CircleAlert, CircleCheck, Clock, Layers, Search} from 'lucide-react';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import {toast} from 'sonner';

import {DetailsRail} from '@/components/shared/details-rail';
import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {PageHeader} from '@/components/shared/layout/page-header';
import {PhoneFrameBottom, PhoneFrameTop} from '@/components/shared/layout/phone-frame';
import {LoadMore} from '@/components/shared/load-more';
import {LoadingBar} from '@/components/shared/loading-bar';
import {SearchInput} from '@/components/shared/search-input';
import {SelectionDock, SelectionLine} from '@/components/shared/selection-dock';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertDismiss,
  AlertTitle,
} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Drawer, DrawerContent, DrawerDescription, DrawerTitle} from '@/components/ui/drawer';
import {TooltipProvider} from '@/components/ui/tooltip';
import {toBankTransactionFilter} from '@/features/banking/api/bank-transaction-filter-params';
import {useBankTransactionLedger} from '@/features/banking/api/use-bank-transaction-ledger';
import {usePreviewBulkCategory} from '@/features/banking/api/use-bulk-category';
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
import {BankTransactionDetailsPanel} from '@/features/banking/components/bank-transaction-details-panel';
import {
  NoMatchingTransactions,
  NoTransactionsYet,
} from '@/features/banking/components/bank-transaction-empty-states';
import {BankTransactionFilterChips} from '@/features/banking/components/bank-transaction-filter-chips';
import {BankTransactionFilterMenu} from '@/features/banking/components/bank-transaction-filter-menu';
import {
  BankTransactionLedger,
  BankTransactionLedgerSkeleton,
} from '@/features/banking/components/bank-transaction-ledger';
import {BankTransactionMoreMenu} from '@/features/banking/components/bank-transaction-more-menu';
import {SummaryStrip} from '@/features/banking/components/bank-transaction-view-totals';
import {CategorizeOneByOne} from '@/features/banking/components/categorize-one-by-one';
import {
  BANK_TRANSACTION_FILTER_KEYS,
  bankTransactionSearchParamsSchema,
} from '@/features/banking/types/bank-transaction';
import {
  dismissWaitingNote,
  useWaitingNoteDismissed,
} from '@/features/banking/use-waiting-note-dismissed';
import {isFilterSet} from '@/features/banking/utils/drill-filters';
import {WAITING_MEANWHILE, formatWaitingNote} from '@/features/banking/utils/formatters';
import {useSettingsView} from '@/features/settings/utils/settings-address';
import {TEXT_LINK} from '@/features/support/constants';
import {useBankTransactionFilterItems} from '@/hooks/use-bank-transaction-filter-items';
import {dateLabel} from '@/hooks/use-bank-transaction-filter-labels';
import {useBankTransactionInspector} from '@/hooks/use-bank-transaction-inspector';
import {useClearBankTransactionSearch} from '@/hooks/use-clear-bank-transaction-search';
import {useDebouncedValue} from '@/hooks/use-debounced-value';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useHasRail} from '@/hooks/use-has-rail';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {useLocalDate} from '@/hooks/use-local-date';
import {useRowSelection} from '@/hooks/use-row-selection';
import {wasToasted} from '@/utils/api';
import {badgeCount} from '@/utils/badge-count';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {PAGE_END_INSET, pageScroller} from '@/utils/page-scroller';
import {pageHead} from '@/utils/page-title';
import {savedDataStatus} from '@/utils/query-status';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The entry Categorize opened in from the list, which its Close steps back past. */
    oneByOneOpened?: boolean;
  }
}

export const Route = createFileRoute('/transactions/')({
  head: pageHead('Transactions'),
  component: TransactionsPage,
  validateSearch: zodValidator(bankTransactionSearchParamsSchema),
  // The list loads more in place, so page keys from older links are dropped; so is the older name the schema reads as
  // `uncategorized`, or it would turn that filter back on after every change.
  search: {
    middlewares: [stripSearchParams(['pageIndex', 'pageSize', 'needsAttention'] as never)],
  },
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function TransactionsPage() {
  const searchParams = Route.useSearch();
  const navigate = useNavigate({from: '/transactions/'});
  const router = useRouter();
  const hasRail = useHasRail();
  const isMobile = useIsMobile();
  const today = useLocalDate();
  const transactionId = searchParams.transactionId;
  const {openTransaction, closeTransaction} = useBankTransactionInspector();
  const [detailsEscapeRef, detailsEscapeToTopmost] = useEscapeToTopmost(() =>
    closeTransaction(false),
  );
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
  const filterItems = useBankTransactionFilterItems(filters, sort, today);
  const {reviewCounts} = useGetBankTransactionReviewCounts();
  const uncategorized = reviewCounts?.uncategorized ?? 0;
  const waitingClosed = useWaitingNoteDismissed(reviewCounts);

  // Picked rows hold while the list shows the same filters and order; another view starts over.
  const selection = useRowSelection(
    transactions.map(({id}) => id),
    JSON.stringify({filters, sort}),
  );
  const picked = selection.allMatching ? total : selection.selectedIds.length;
  const tooMany = !selection.allMatching && picked > BANK_TRANSACTION_BULK_MAX_IDS;
  const [selectMode, setSelectMode] = useState(false);
  const picking = selectMode || picked > 0;
  const [bulkDraft, setBulkDraft] = useState<BulkCategoryDraft | null>(null);
  const {previewBulkCategory, isPending: isCheckingBulk} = usePreviewBulkCategory();
  const endSelection = () => {
    selection.clear();
    setSelectMode(false);
    setBulkDraft(null);
  };
  // Escape reaches the selection last: a menu, pop-up or sheet that closes on it has already taken it, and the
  // details beside the list close first.
  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !picking) return;
    if (hasRail && transactionId) return;
    // In a text field Escape belongs to the field.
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
  // What the picked rows add up to, skipping rows no total counts: left out, in a hidden account, or an own transfer
  // or currency exchange. Rows in one currency add up in it; rows in several add up in the reporting currency when
  // each has an amount in it. Rows not loaded have no amount here, so every matching row shows none.
  const selectedTotal = () => {
    if (selection.allMatching || picked === 0) return null;
    const rows = transactions.filter(
      (row) =>
        selection.isSelected(row.id) &&
        !row.leftOutOfTotals &&
        !row.bankAccountHidden &&
        row.cashFlowTreatment !== 'INTERNAL',
    );
    if (rows.length === 0) return null;
    const [currency, ...otherCurrencies] = new Set(rows.map((row) => row.currency));
    if (otherCurrencies.length === 0) {
      return formatCurrency(sumAmounts(rows.map((row) => row.amount)), currency);
    }
    const baseAmounts = rows.map((row) => row.amountInBaseCurrency);
    if (!totals?.baseCurrency || baseAmounts.some((amount) => amount === null)) return null;
    return formatCurrency(sumAmounts(baseAmounts as string[]), totals.baseCurrency);
  };
  const selectMore = () => {
    if (selection.allMatching) return null;
    if (!selection.allSelected) {
      const shown = transactions.length;
      const label = total > shown ? `Select ${shown} shown` : `Select all ${shown}`;
      return {label: hasRail ? label : 'Select all', onSelect: selection.toggleAll};
    }
    if (total <= transactions.length) return null;
    return {
      label: hasRail ? `Select all ${total}` : `All ${total}`,
      onSelect: selection.selectAllMatching,
    };
  };
  const selectionSummary = {
    label: summaryLabel(selection.allMatching, picked),
    detail: tooMany ? `Up to ${BANK_TRANSACTION_BULK_MAX_IDS} at once` : selectedTotal(),
    selectMore: selectMore(),
  };
  // Every matching row goes as the list's filters, which the server matches again when it writes.
  const bulkSelection = (): BankTransactionBulkSelection =>
    selection.allMatching
      ? {filter: toBankTransactionFilter(filters)}
      : {transactionIds: selection.selectedIds};
  const pickBulkCategory = (category: BankTransactionCategory) => {
    const picks = bulkSelection();
    previewBulkCategory(
      {...picks, category},
      {
        onSuccess: (preview) => setBulkDraft({selection: picks, category, preview}),
        onError: (error) => {
          if (!wasToasted(error)) {
            toast.error("Couldn't check the other transactions. Nothing was saved. Try again.");
          }
        },
      },
    );
  };
  const {updateBulkLeftOutOfTotals, isPending: isSavingLeftOut} = useUpdateBulkLeftOutOfTotals();
  // Every picked row is left out already, so the bar offers Count in totals. With every matching row
  // picked, the loaded rows stand for the rest: the write sets the same value on every matching row,
  // so the label always says what the write does.
  const leftOutIds = new Set(transactions.filter((row) => row.leftOutOfTotals).map(({id}) => id));
  const allLeftOut = selection.allMatching
    ? transactions.length > 0 && transactions.every((row) => row.leftOutOfTotals)
    : picked > 0 && selection.selectedIds.every((id) => leftOutIds.has(id));
  const applyLeftOut = async (leftOutOfTotals: boolean) => {
    try {
      await updateBulkLeftOutOfTotals({...bulkSelection(), leftOutOfTotals});
      // Rows past the loaded ones change too, so the outcome is said once.
      toast.success(
        leftOutOfTotals ? `${picked} left out of totals` : `${picked} counted in totals again`,
      );
      endSelection();
    } catch (error) {
      if (!wasToasted(error)) toast.error("Couldn't change what counts in totals. Try again.");
    }
  };
  const {bulkTag, isPending: isTagging} = useBulkTag();
  const {createTag, isPending: isCreatingTag} = useCreateTag();
  const applyTag = async (tag: Tag) => {
    try {
      await bulkTag({...bulkSelection(), tagId: tag.id});
      toast.success(`Tagged ${picked} with ${tag.name}`);
      endSelection();
    } catch (error) {
      if (!wasToasted(error)) toast.error("Couldn't add the tag. Try again.");
    }
  };
  const createAndApplyTag = async (name: string) => {
    try {
      await applyTag(await createTag({name}));
    } catch (error) {
      const failure = tagSaveFailure(error, "Couldn't create the tag. Try again.");
      if (failure) toast.error(failure);
    }
  };
  // The step stands for the rows it was asked for: picking or dropping a row, or another view, ends it.
  const isDraftSelection = ({selection: {transactionIds}}: BulkCategoryDraft) =>
    transactionIds
      ? !selection.allMatching &&
        transactionIds.length === picked &&
        transactionIds.every((id) => selection.isSelected(id))
      : selection.allMatching;
  const activeDraft = bulkDraft && isDraftSelection(bulkDraft) ? bulkDraft : null;
  if (bulkDraft && !activeDraft) setBulkDraft(null);
  const bulkStep = activeDraft && (
    <BulkCategoryStep
      draft={activeDraft}
      onDone={endSelection}
      onCancel={() => setBulkDraft(null)}
    />
  );
  const panelOpen = hasRail && Boolean(transactionId);

  const clearSearchKeys = useClearBankTransactionSearch();
  const clearAll = () => clearSearchKeys(...BANK_TRANSACTION_FILTER_KEYS);
  // A row is uncategorized or waiting, never both, so showing one list leaves the other.
  const showWaiting = () =>
    void navigate({search: (prev) => ({...prev, uncategorized: undefined, waiting: true})});
  const showUncategorized = () =>
    void navigate({search: (prev) => ({...prev, waiting: undefined, uncategorized: true})});

  // Offline, a list never loaded reads as unavailable; a later page that fails keeps the rows (see LoadMore).
  const status = savedDataStatus(pages);
  const isPending = status.isPending;
  const isError = status.isError && pages.data === undefined;
  // Every transaction sits in a bank account, so without one the unfiltered list is empty before it answers.
  const knownEmpty = useHasNoBankAccounts() && isPending && !isFiltered;
  // Rows kept from the previous filters say nothing about whether the account has any.
  const isEmpty =
    knownEmpty ||
    (!isPending && !isError && !pages.isPlaceholderData && total === 0 && !isFiltered);
  const matching = pages.data === undefined ? undefined : total;
  const totalsProps = {
    totals,
    settled: !pages.isPlaceholderData && !totalsPlaceholder,
    missingLinked: filters.baseAmount !== 'MISSING',
    scope:
      filters.date?.from || filters.date?.to
        ? dateLabel(filters.date, parseISO(today))
        : 'All dates',
  };
  const listSettledEmpty = !isPending && !pages.isPlaceholderData && transactions.length === 0;
  const showTotals = !filters.uncategorized && !listSettledEmpty && !totalsFailed;
  // Only Uncategorized narrows the list: none left is done, not a filter that matches nothing.
  const onlyUncategorized = Boolean(filters.uncategorized) && countOtherFilters(filters) === 0;

  const emptyState = () => {
    if (onlyUncategorized)
      return (
        <StateMessage
          icon={CircleCheck}
          title='All categorized'
          description='Every transaction has a category.'
        />
      );
    if (isFiltered) return <NoMatchingTransactions filters={filters} onClearFilters={clearAll} />;
    return <NoTransactionsYet />;
  };
  const list = isPending ? (
    <BankTransactionLedgerSkeleton />
  ) : (
    <>
      <BankTransactionLedger
        transactions={transactions}
        groupByDay={sort.by === 'date'}
        selectedId={transactionId}
        dayTotals={dayTotals}
        selection={{rows: selection, picking}}
        empty={<div className='mt-2'>{emptyState()}</div>}
        onTransactionSelect={openTransaction}
      />
      {/* Rows kept from the previous filters can't be continued. */}
      {!pages.isPlaceholderData && <LoadMore query={pages} />}
    </>
  );

  const categorizeList = filters.waiting ? 'waiting' : 'uncategorized';
  const toCategorize = filters.waiting ? (reviewCounts?.waiting ?? 0) : uncategorized;
  const categorize = (filters.uncategorized || filters.waiting) && toCategorize > 0 && (
    <Button
      className='shrink-0'
      onClick={() =>
        void navigate({
          search: (prev) => ({...prev, oneByOne: true}),
          state: {oneByOneOpened: true},
        })
      }
    >
      <Layers aria-hidden='true' />
      Categorize
    </Button>
  );
  // A phone under 360px has no room beside the title and its three buttons, so there the count leads the line under it.
  const uncategorizedChip = (placement: 'header' | 'below') =>
    uncategorized > 0 &&
    !filters.uncategorized && (
      <Button
        variant='quiet'
        aria-label={`${uncategorized.toLocaleString()} uncategorized`}
        data-narrow-only={placement === 'below' || undefined}
        className={cn(
          'shrink-0 max-sm:gap-1.5 max-sm:px-1.5',
          placement === 'header' ? 'max-[22.5rem]:hidden' : 'min-[22.5rem]:hidden',
        )}
        onClick={showUncategorized}
      >
        <CircleAlert aria-hidden='true' className='text-warning' />
        <span aria-hidden='true'>
          {isMobile ? badgeCount(uncategorized) : uncategorized.toLocaleString()}
          <span className='@max-xl:hidden'> uncategorized</span>
        </span>
      </Button>
    );
  const [searchOpen, setSearchOpen] = useState(false);
  const toolbar = useRef<HTMLDivElement>(null);
  // Safari keeps focus where it was when a button is tapped, so the field blurs to nothing just before Close search or
  // the field's × gets its click. A press that began in the toolbar is theirs to act on, not a reason to close the
  // search.
  const pressedInToolbar = useRef(false);
  useEffect(() => {
    if (searchOpen) toolbar.current?.querySelector('input')?.focus();
  }, [searchOpen]);
  // Close search starts the box over, so text typed inside its pause is dropped with the search in force.
  const [searchRun, setSearchRun] = useState(0);
  const closeSearch = () => {
    setSearchOpen(false);
    setSearchRun((run) => run + 1);
    clearSearchKeys('search');
  };
  const selectionLine = !hasRail && picking;
  // The toolbar gives way to the selection line without a blur, so the search box it held open closes here.
  if (selectionLine && searchOpen) setSearchOpen(false);

  const ledger = (
    <div
      data-pinned-list
      // How far down the day labels pin: at the top on phones, whose frame holds the title row or the selection line;
      // wider, under the 3rem selection line, or the title row where it pins.
      className={cn(
        '[--pinned-top:0px]',
        (hasRail || selectionLine) && 'md:[--pinned-top:3rem]',
        isPending && LOADING_COLUMN,
      )}
    >
      {selectionLine ? (
        <PhoneFrameTop>
          {/* The frame draws the hairline under what is stuck there. */}
          <div data-stuck='' data-offline-icon='' className='contents'>
            <SelectionLine
              summary={selectionSummary}
              onDone={endSelection}
              className='z-20 md:sticky md:top-0 md:-mx-(--page-inset) md:-mt-2.75 [@media(max-height:30rem)]:static'
            />
          </div>
        </PhoneFrameTop>
      ) : (
        // One line, 48px tall whatever it holds, since the day labels pin that far down.
        <PageHeader
          pinned
          ref={toolbar}
          onPointerDown={() => {
            pressedInToolbar.current = true;
          }}
          onPointerCancel={() => {
            pressedInToolbar.current = false;
          }}
          onClick={() => {
            pressedInToolbar.current = false;
          }}
          // Typing in the wide toolbar's own field, the search stays open when a turned phone narrows it.
          onFocus={(event) => {
            // React also bubbles focus here from the filter menu's own search box, outside this row.
            const ownField = event.currentTarget.contains(event.target);
            if (ownField && event.target instanceof HTMLInputElement) setSearchOpen(true);
          }}
          onBlur={(event) => {
            const pressed = pressedInToolbar.current;
            pressedInToolbar.current = false;
            if (!pressed && !event.currentTarget.contains(event.relatedTarget))
              setSearchOpen(false);
          }}
          data-testid='transactions-toolbar'
          data-offline-icon=''
          className='@container'
        >
          <h1 className={cn('min-w-0 truncate text-page-title', searchOpen && '@max-xl:sr-only')}>
            Transactions
          </h1>
          <div className={cn('flex flex-1', searchOpen && '@max-xl:hidden')}>
            {uncategorizedChip('header')}
          </div>
          {searchOpen && (
            <Button
              variant='ghost'
              size='icon'
              className='-ml-3 shrink-0 @xl:hidden [&_svg]:size-6'
              aria-label='Close search'
              onClick={closeSearch}
            >
              <ChevronLeft aria-hidden='true' />
            </Button>
          )}
          <LedgerSearch
            key={searchRun}
            search={filters.search}
            wrapperClassName={cn('@xl:w-64', searchOpen ? '@max-xl:flex-1' : '@max-xl:hidden')}
          />
          <div className={cn('-mr-2 flex shrink-0 items-center', searchOpen && '@max-xl:hidden')}>
            <Button
              variant={filters.search ? 'secondary' : 'ghost'}
              size='icon'
              className='shrink-0 @xl:hidden'
              aria-label={filters.search ? `Search: ${filters.search}` : 'Search'}
              onClick={() => setSearchOpen(true)}
            >
              <Search aria-hidden='true' />
            </Button>
            <BankTransactionFilterMenu
              items={filterItems}
              filters={filters}
              sort={sort}
              today={today}
              total={matching}
            />
            <BankTransactionMoreMenu
              filters={filters}
              onSelect={hasRail ? undefined : () => setSelectMode(true)}
            />
          </div>
        </PageHeader>
      )}
      <div className='mt-2 flex items-center gap-2 empty:hidden min-[22.5rem]:[&:not(:has(>:not([data-narrow-only])))]:hidden'>
        {isMobile && uncategorizedChip('below')}
        <BankTransactionFilterChips
          items={filterItems}
          filters={filters}
          sort={sort}
          today={today}
          total={matching}
          wrap={!hasRail && !isMobile}
        />
        {categorize}
      </div>
      <div className={cn('mt-2', isPending && 'min-h-0 grow basis-0 overflow-y-clip')}>
        <div
          className={cn(
            'grid gap-2 transition-opacity duration-200',
            // Rows for the previous filters stay put but fade, after a beat so quick answers don't flicker.
            pages.isPlaceholderData && 'opacity-50 delay-150',
          )}
          aria-busy={pages.isPlaceholderData || undefined}
        >
          {!filters.uncategorized && reviewCounts?.waitingUntil && !waitingClosed && (
            <Alert data-testid='waiting-note' className='mt-2'>
              <Clock aria-hidden='true' />
              <AlertTitle>
                {formatWaitingNote(reviewCounts.waiting, reviewCounts.waitingUntil)}.
              </AlertTitle>{' '}
              <AlertDescription>
                {WAITING_MEANWHILE}.{' '}
                <Link to='/settings/categories' className={TEXT_LINK}>
                  AI allowance
                </Link>
              </AlertDescription>
              {!filters.waiting && (
                <AlertAction>
                  <Button variant='outline' onClick={showWaiting}>
                    Show
                  </Button>
                </AlertAction>
              )}
              <AlertDismiss
                onClick={() =>
                  dismissWaitingNote(reviewCounts.waitingLast ?? reviewCounts.waitingUntil!)
                }
              />
            </Alert>
          )}
          {list}
        </div>
      </div>
      <PhoneFrameBottom inFlow={isPending}>
        {picked > 0 ? (
          <SelectionDock
            aria-label='Selected transactions'
            summary={selectionSummary}
            onClear={endSelection}
            ref={footerClearance}
            className={LIST_FOOTER}
            data-testid='bank-transaction-bulk-bar'
          >
            <BulkCategoryAction
              count={picked}
              tooMany={tooMany}
              sheet={!hasRail}
              isChecking={isCheckingBulk}
              onPick={pickBulkCategory}
              step={hasRail ? bulkStep : undefined}
              onStepClose={() => setBulkDraft(null)}
            />
            <BulkLeftOutAction
              tooMany={tooMany}
              allLeftOut={allLeftOut}
              isSaving={isSavingLeftOut}
              onApply={(leftOutOfTotals) => void applyLeftOut(leftOutOfTotals)}
            />
            <BulkTagAction
              count={picked}
              tooMany={tooMany}
              sheet={!hasRail}
              isSaving={isTagging || isCreatingTag}
              onPick={(tag) => void applyTag(tag)}
              onCreate={(name) => void createAndApplyTag(name)}
            />
          </SelectionDock>
        ) : (
          showTotals && (
            <div
              ref={footerClearance}
              className={cn(
                LIST_FOOTER,
                '@container flex min-h-11 items-center border-t bg-background px-(--page-inset) py-2.5',
              )}
              data-testid='transactions-totals-footer'
            >
              <SummaryStrip {...totalsProps} />
            </div>
          )
        )}
      </PhoneFrameBottom>
    </div>
  );

  const pageBody = () => {
    if (isError)
      return (
        <TitledNotice>
          <LoadErrorState
            title="Couldn't load transactions"
            error={pages.error}
            onRetry={() => pages.refetch()}
          >
            {isFiltered && (
              <Button variant='ghost' onClick={clearAll}>
                Clear filters
              </Button>
            )}
          </LoadErrorState>
        </TitledNotice>
      );
    if (isEmpty)
      return (
        <TitledNotice>
          <NoTransactionsYet />
        </TitledNotice>
      );
    return ledger;
  };

  return (
    <TooltipProvider delayDuration={300}>
      {/* The first load shows skeleton rows; a refetch after a filter change uses the page's bar, never one on a card. */}
      <LoadingBar isPending={pages.isPlaceholderData} />
      <AppBodyLayout>
        <div className='min-w-0'>{pageBody()}</div>
      </AppBodyLayout>
      {/* Beside the list, which narrows for it; a link to one row opens it whatever the list holds. */}
      {panelOpen && transactionId && (
        <DetailsRail label='Transaction details' onClose={() => closeTransaction(false)}>
          <div
            data-testid='bank-transaction-inspector'
            className='flex min-h-0 flex-1 flex-col overflow-hidden'
          >
            <BankTransactionDetailsPanel
              transactionId={transactionId}
              onClose={() => closeTransaction(false)}
              focusOnOpen
            />
          </div>
        </DetailsRail>
      )}
      {!hasRail && (
        <Drawer open={Boolean(transactionId)} onOpenChange={closeTransaction}>
          <DrawerContent
            ref={detailsEscapeRef}
            onEscapeKeyDown={detailsEscapeToTopmost}
            data-testid='bank-transaction-inspector'
            className='max-h-[90dvh] gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)]'
          >
            <DrawerDescription className='sr-only'>
              Payment summary and editable transaction details
            </DrawerDescription>
            {transactionId && (
              <BankTransactionDetailsPanel
                transactionId={transactionId}
                onClose={() => closeTransaction(false)}
                renderTitle={(title) => <DrawerTitle asChild>{title}</DrawerTitle>}
                pinClose={false}
              />
            )}
          </DrawerContent>
        </Drawer>
      )}
      {!hasRail && (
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
          // Close steps back to the list it opened from; opened from a link, it replaces its own entry.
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

/**
 * Where the list's footer sits, the totals or the dock for picked rows: in the flow after the rows, so scrolled to the
 * end the last one sits above it. Pinned, its negative margin reaches over AppBodyLayout's bottom margin, so it stays
 * on the window's edge there too. On phones the frame holds it (PhoneFrameBottom), and in short windows it scrolls with
 * the rows.
 */
const LIST_FOOTER =
  'z-20 in-data-page-scroller:-mx-(--page-inset) in-data-page-scroller:mt-4 in-data-page-scroller:-mb-6 md:sticky md:bottom-0 [@media(max-height:30rem)]:static md:[@media(max-height:30rem)]:mb-0!';

/**
 * The list's column while it loads, as tall as the page's scroller leaves it, so the placeholder rows fill it and the
 * totals sit where LIST_FOOTER pins them under a long list. What it loses is AppBodyLayout's margins, plus from `md`
 * the content card's 8px margins and hairlines, and on phones the 3rem title row and the tab bar's 3.5rem row
 * with a hairline each, where the totals wait in the column until the rows arrive.
 */
const LOADING_COLUMN =
  'flex min-h-[calc(100svh-(--spacing(16))-1px-1px)] flex-col max-md:min-h-[calc(100svh-(--spacing(32))-1px-1px-env(safe-area-inset-bottom))]';

function summaryLabel(allMatching: boolean, picked: number) {
  if (picked === 0) return 'Select transactions';
  return allMatching ? `All ${picked} selected` : `${picked} selected`;
}

/** Adds amounts in cents, so a long selection adds up to the cent. */
const sumAmounts = (amounts: string[]) =>
  amounts.reduce((cents, amount) => cents + Math.round(Number(amount) * 100), 0) / 100;

function TitledNotice({children}: {children: React.ReactNode}) {
  return (
    <>
      <PageHeader data-offline-icon=''>
        <h1 className='text-page-title'>Transactions</h1>
      </PageHeader>
      <div className='mt-4'>{children}</div>
    </>
  );
}

function countOtherFilters(filters: ReturnType<typeof useBankTransactionLedger>['filters']) {
  return (
    BANK_TRANSACTION_FILTER_KEYS.filter(
      (key) => key !== 'uncategorized' && key !== 'search' && isFilterSet(filters[key]),
    ).length + (filters.search?.trim() ? 1 : 0)
  );
}

/**
 * Keeps what the keyboard focuses clear of the list's footer, the totals or the dock, which covers the last rows where
 * it pins over them.
 */
const footerClearance = (footer: HTMLElement | null) => {
  const scroller = pageScroller();
  const root = scroller?.parentElement;
  if (!footer || !scroller || !root) return;
  const update = () => {
    // On phones the frame holds the footer, and on short windows it scrolls with the list: either way it covers nothing.
    const pins = getComputedStyle(footer).position === 'sticky';
    const covered = pins ? `${footer.offsetHeight}px` : '';
    scroller.style.scrollPaddingBottom = covered;
    root.style.setProperty(PAGE_END_INSET, covered);
  };
  const observer = new ResizeObserver(update);
  observer.observe(footer);
  window.addEventListener('resize', update);
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', update);
    scroller.style.scrollPaddingBottom = '';
    root.style.removeProperty(PAGE_END_INSET);
  };
};

/** The search box. It holds what is typed, so a keystroke re-renders only the box, and applies it after a pause. */
function LedgerSearch({
  search,
  wrapperClassName = 'flex-1 md:w-64',
}: {
  search: string | undefined;
  wrapperClassName?: string;
}) {
  const navigate = useNavigate({from: '/transactions/'});
  const [input, setInput] = useState(search || '');
  // A search changed elsewhere (applied, cleared, back navigation) replaces what is typed.
  const [shownSearch, setShownSearch] = useState(search);
  if (search !== shownSearch) {
    setShownSearch(search);
    setInput(search || '');
  }
  const settled = useDebouncedValue(input);
  // Settings opened over this page keeps its own address; what was typed applies once it closes.
  const settingsOpen = useSettingsView() !== undefined;
  useEffect(() => {
    const next = settled.trim() || undefined;
    // What is typed applies once it has stood still; a search changed elsewhere has already replaced it.
    if (settingsOpen || settled !== input || next === search) return;
    void navigate({search: (prev) => ({...prev, search: next})});
  }, [search, navigate, input, settled, settingsOpen]);

  return (
    <SearchInput
      value={input}
      onValueChange={setInput}
      // Clearing applies at once instead of after the typing pause.
      onClear={() => void navigate({search: (prev) => ({...prev, search: undefined})})}
      maxLength={BANK_TRANSACTION_SEARCH_MAX_LENGTH}
      placeholder='Search…'
      aria-label='Search transactions'
      wrapperClassName={wrapperClassName}
      // On phones the bar has 2px over the field, too little for an outline around it.
      className='max-md:focus-visible:-outline-offset-2'
      data-testid='bank-transactions-search'
    />
  );
}
