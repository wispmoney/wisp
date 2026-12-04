import {createFileRoute, stripSearchParams, useNavigate, useRouter} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';
import {
  BANK_TRANSACTION_BULK_MAX_IDS,
  BANK_TRANSACTION_SEARCH_MAX_LENGTH,
  type BankTransactionBulkSelection,
  BankTransactionCategory,
  type Tag,
} from '@wisp/contracts';
import {parseISO} from 'date-fns';
import {Check, CircleCheck, Clock, Layers, ListChecks, X} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {toast} from 'sonner';

import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {LoadMore} from '@/components/shared/load-more';
import {LoadingBar} from '@/components/shared/loading-bar';
import {SearchInput} from '@/components/shared/search-input';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Alert, AlertAction, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Drawer, DrawerContent, DrawerDescription, DrawerTitle} from '@/components/ui/drawer';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '@/components/ui/tabs';
import {TooltipProvider} from '@/components/ui/tooltip';
import {toBankTransactionFilter} from '@/features/banking/api/bank-transaction-filter-params';
import {useBankTransactionLedger} from '@/features/banking/api/use-bank-transaction-ledger';
import {usePreviewBulkCategory} from '@/features/banking/api/use-bulk-category';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useUpdateBulkLeftOutOfTotals} from '@/features/banking/api/use-left-out-of-totals';
import {tagSaveFailure, useBulkTag, useCreateTag} from '@/features/banking/api/use-notes-and-tags';
import {
  BankTransactionBulkBar,
  BulkCategoryAction,
  BulkLeftOutAction,
  BulkTagAction,
} from '@/features/banking/components/bank-transaction-bulk-bar';
import {
  type BulkCategoryDraft,
  BulkCategoryStep,
} from '@/features/banking/components/bank-transaction-bulk-category-step';
import {BankTransactionDetailsPanel} from '@/features/banking/components/bank-transaction-details-panel';
import {
  NoMatchingTransactions,
  NoTransactionsYet,
} from '@/features/banking/components/bank-transaction-empty-states';
import {
  BankTransactionFilterActions,
  BankTransactionFilterChips,
} from '@/features/banking/components/bank-transaction-filter-chips';
import {BankTransactionLedger} from '@/features/banking/components/bank-transaction-ledger';
import {BankTransactionSortMenu} from '@/features/banking/components/bank-transaction-sort-menu';
import {SummaryStrip} from '@/features/banking/components/bank-transaction-view-totals';
import {ExportViewButton} from '@/features/banking/components/export-view-button';
import {ToCheckOneByOne} from '@/features/banking/components/to-check-one-by-one';
import {
  BANK_TRANSACTION_FILTER_KEYS,
  bankTransactionSearchParamsSchema,
} from '@/features/banking/types/bank-transaction';
import {
  dismissWaitingNote,
  useWaitingNoteDismissed,
} from '@/features/banking/use-waiting-note-dismissed';
import {WAITING_MEANWHILE, formatWaitingTransactions} from '@/features/banking/utils/formatters';
import {Bone, LoadingLabel, TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {dateLabel} from '@/hooks/use-bank-transaction-filter-labels';
import {useBankTransactionInspector} from '@/hooks/use-bank-transaction-inspector';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useHasRail} from '@/hooks/use-has-rail';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {useLocalDate} from '@/hooks/use-local-date';
import {useRowSelection} from '@/hooks/use-row-selection';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';
import {savedDataStatus} from '@/utils/query-status';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The entry One by one opened in from the list, which its Close steps back past. */
    oneByOneOpened?: boolean;
  }
}

export const Route = createFileRoute('/transactions/')({
  head: pageHead('Transactions'),
  component: TransactionsPage,
  validateSearch: zodValidator(bankTransactionSearchParamsSchema),
  // The list loads more in place, so page keys from older links are dropped.
  search: {
    middlewares: [stripSearchParams(['pageIndex', 'pageSize'] as never)],
  },
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

const CHIP_FILTER_KEYS = BANK_TRANSACTION_FILTER_KEYS.filter(
  (key) => key !== 'needsAttention' && key !== 'waiting' && key !== 'search',
);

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
  const {reviewCounts} = useGetBankTransactionReviewCounts();
  const toCheck = reviewCounts?.needsAttention ?? 0;
  const tab = filters.needsAttention ? 'check' : filters.waiting ? 'waiting' : 'all';
  const showsWaitingTab = (reviewCounts?.waiting ?? 0) > 0 || tab === 'waiting';
  const waitingClosed = useWaitingNoteDismissed(reviewCounts);

  // Picked rows hold while the list shows the same filters and order; another view starts over.
  const selection = useRowSelection(
    transactions.map(({id}) => id),
    JSON.stringify({filters, sort}),
  );
  const picked = selection.allMatching ? total : selection.selectedIds.length;
  const tooMany = !selection.allMatching && picked > BANK_TRANSACTION_BULK_MAX_IDS;
  const [selectMode, setSelectMode] = useState(false);
  const showCheckboxes = hasRail || selectMode;
  const [bulkDraft, setBulkDraft] = useState<BulkCategoryDraft | null>(null);
  const {previewBulkCategory, isPending: isCheckingBulk} = usePreviewBulkCategory();
  const endSelection = () => {
    selection.clear();
    setSelectMode(false);
    setBulkDraft(null);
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
  const panelOpen = hasRail && Boolean(bulkStep || transactionId);

  const clearAll = () =>
    void navigate({
      search: (prev) => ({
        ...prev,
        ...Object.fromEntries(BANK_TRANSACTION_FILTER_KEYS.map((key) => [key, undefined])),
      }),
    });
  const clearChips = () =>
    void navigate({
      search: (prev) => ({
        ...prev,
        ...Object.fromEntries(CHIP_FILTER_KEYS.map((key) => [key, undefined])),
      }),
    });
  const showTab = (next: string) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        needsAttention: next === 'check' ? true : undefined,
        waiting: next === 'waiting' ? true : undefined,
      }),
    });

  // Offline, a list never loaded reads as unavailable; a later page that fails keeps the rows (see LoadMore).
  const status = savedDataStatus(pages);
  const isPending = status.isPending;
  const isError = status.isError && pages.data === undefined;
  // Rows kept from the previous filters say nothing about whether the account has any.
  const isEmpty = !isPending && !isError && !pages.isPlaceholderData && total === 0 && !isFiltered;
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
  const showTotals = tab !== 'check' && !listSettledEmpty && !totalsFailed;
  // Only the tab narrows the list: nothing left to check is done, not a filter that matches nothing.
  const onlyTab = tab === 'check' && countOtherFilters(filters) === 0;

  const list = isPending ? (
    <LedgerSkeleton />
  ) : (
    <>
      <BankTransactionLedger
        transactions={transactions}
        groupByDay={sort.by === 'date'}
        selectedId={transactionId}
        dayTotals={dayTotals}
        selection={
          showCheckboxes
            ? {
                rows: selection,
                picking: selectMode || picked > 0,
                matching: total,
                filtered: isFiltered,
              }
            : undefined
        }
        empty={
          onlyTab ? (
            <StateMessage
              icon={CircleCheck}
              title='All checked'
              description='Every transaction has a category.'
            />
          ) : isFiltered ? (
            <NoMatchingTransactions filters={filters} onClearFilters={clearAll} />
          ) : (
            <NoTransactionsYet />
          )
        }
        onTransactionSelect={openTransaction}
      />
      {/* Rows kept from the previous filters can't be continued. */}
      {!pages.isPlaceholderData && <LoadMore query={pages} />}
      {picked > 0 && (
        <BankTransactionBulkBar count={picked} tooMany={tooMany} onClear={endSelection}>
          <BulkCategoryAction
            count={picked}
            tooMany={tooMany}
            sheet={!hasRail}
            isChecking={isCheckingBulk}
            onPick={pickBulkCategory}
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
        </BankTransactionBulkBar>
      )}
    </>
  );

  const tabs = (
    <TabsList aria-label='Transactions to show'>
      <TabsTrigger value='all'>All</TabsTrigger>
      <TabsTrigger value='check'>
        To check
        {toCheck > 0 && (
          <span className='grid h-4.5 min-w-4.5 place-items-center rounded-full bg-primary px-1 numeric text-caption font-semibold text-primary-foreground'>
            {toCheck > 99 ? '99+' : toCheck}
          </span>
        )}
      </TabsTrigger>
      {showsWaitingTab && <TabsTrigger value='waiting'>Waiting</TabsTrigger>}
    </TabsList>
  );
  const [toolbarMarker, toolbarStuck] = useScrolledAbove();
  const footerClearance = useFooterClearance();
  const oneByOne = tab === 'check' && toCheck > 0 && (
    <Button
      className={cn(hasRail && 'shrink-0 @max-3xl:w-8 @max-3xl:px-0')}
      onClick={() =>
        void navigate({
          search: (prev) => ({...prev, oneByOne: true}),
          state: {oneByOneOpened: true},
        })
      }
    >
      <Layers aria-hidden='true' />
      <span className={cn(hasRail && '@max-3xl:sr-only')}>One by one</span>
    </Button>
  );

  return (
    <TooltipProvider delayDuration={300}>
      {/* The first load shows skeleton rows; a refetch after a filter change uses the page's bar, never one on a card. */}
      <LoadingBar isPending={pages.isPlaceholderData} />
      <div
        className={cn(
          'transition-[padding] duration-200 motion-reduce:transition-none',
          panelOpen && 'pr-80 xl:pr-104',
        )}
      >
        <AppBodyLayout>
          <div className='min-w-0'>
            {isError ? (
              <>
                {/* The title on a row of its own, so what follows starts where other pages' content does. */}
                <div className='mb-5'>
                  <h1 className='text-page-title'>Transactions</h1>
                </div>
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
              </>
            ) : isEmpty ? (
              <>
                {/* The title on a row of its own, so what follows starts where other pages' content does. */}
                <div className='mb-5'>
                  <h1 className='text-page-title'>Transactions</h1>
                </div>
                <NoTransactionsYet />
              </>
            ) : (
              <Tabs
                value={tab}
                onValueChange={showTab}
                data-pinned-list
                // How far down the day labels pin: under the phone header or the pinned toolbar, both 3rem tall.
                className={
                  hasRail ? '[--pinned-top:3rem]' : '[--pinned-top:3rem] md:[--pinned-top:0px]'
                }
              >
                {hasRail ? (
                  <>
                    <h1 className='mb-2 text-page-title'>Transactions</h1>
                    <div ref={toolbarMarker} aria-hidden='true' />
                    {/* 48px tall whatever it holds, since the day labels pin that far down. Under 28rem, beside the rail with touch-sized
                        buttons, tighter tabs and gaps leave the search 128px; they're set on the children, since a
                        container query styles only what is inside the container. */}
                    <div
                      data-stuck={toolbarStuck || undefined}
                      data-testid='transactions-toolbar'
                      className='@container sticky top-0 z-20 -mx-4 flex h-12 items-center gap-2 border-b border-transparent bg-background px-4 transition-colors duration-200 data-stuck:border-border motion-reduce:transition-none @max-md:[&_[role=tab]]:px-2 @max-md:[&>*+*]:-ml-1 [@media(max-height:30rem)]:static'
                    >
                      {tabs}
                      {oneByOne}
                      <LedgerSearch
                        search={filters.search}
                        wrapperClassName='ml-auto max-w-80 min-w-16 flex-1'
                      />
                      <BankTransactionFilterActions
                        filters={filters}
                        today={today}
                        compact='narrow'
                      />
                      <BankTransactionSortMenu sort={sort} compact='narrow' />
                      {/* Under 28rem the search would drop below 128px; closing the open transaction brings Export back. */}
                      <ExportViewButton filters={filters} className='@max-md:hidden' />
                    </div>
                    <div className='mt-2 empty:hidden'>
                      <BankTransactionFilterChips
                        filters={filters}
                        today={today}
                        onClear={clearChips}
                      />
                    </div>
                  </>
                ) : (
                  <div className='grid gap-4'>
                    {/* Select overhangs the title's 26px row (44px tall on phones and touch screens, 32px otherwise), so the
                        title starts where other pages' do; the padding keeps the next row clear of it. */}
                    <div className='flex items-center justify-between gap-3 max-md:pb-2.25 md:pb-0.75 md:pointer-coarse:pb-2.25'>
                      <h1 className='text-page-title'>Transactions</h1>
                      <Button
                        variant={selectMode ? 'default' : 'outline'}
                        aria-pressed={selectMode}
                        onClick={() => (selectMode ? endSelection() : setSelectMode(true))}
                        className={cn(
                          '-my-2.25 shrink-0 max-sm:h-11 md:-my-1 md:pointer-coarse:-my-2.25',
                          selectMode && 'border border-transparent',
                        )}
                      >
                        {selectMode ? (
                          <Check aria-hidden='true' />
                        ) : (
                          <ListChecks aria-hidden='true' />
                        )}
                        {/* Both labels share one cell, so the button keeps the wider one's width in either state. */}
                        <span className='grid'>
                          <span
                            className={cn('col-start-1 row-start-1', selectMode && 'invisible')}
                          >
                            Select
                          </span>
                          <span
                            className={cn('col-start-1 row-start-1', !selectMode && 'invisible')}
                          >
                            Done
                          </span>
                        </span>
                      </Button>
                    </div>
                    <div className='flex min-w-0 items-center gap-2'>
                      <LedgerSearch search={filters.search} />
                      <BankTransactionSortMenu sort={sort} />
                      <ExportViewButton filters={filters} />
                    </div>
                    <div className='flex flex-wrap items-center gap-2'>
                      {tabs}
                      {oneByOne}
                      {/* Beside One by one, the filter button keeps to its + so the row holds on one line. */}
                      <BankTransactionFilterActions
                        filters={filters}
                        today={today}
                        onClear={clearChips}
                        compact={Boolean(oneByOne)}
                      />
                    </div>
                    <BankTransactionFilterChips filters={filters} today={today} wrap={!isMobile} />
                  </div>
                )}
                <TabsContent value={tab} className='mt-6 max-lg:mt-5' tabIndex={-1}>
                  <div
                    className={cn(
                      'grid gap-2 transition-opacity duration-200',
                      // Rows for the previous filters stay put but fade, after a beat so quick answers don't flicker.
                      pages.isPlaceholderData && 'opacity-50 delay-150',
                    )}
                    aria-busy={pages.isPlaceholderData || undefined}
                  >
                    {tab !== 'check' && reviewCounts?.waitingUntil && !waitingClosed && (
                      <Alert data-testid='waiting-note'>
                        <Clock aria-hidden='true' />
                        <AlertTitle>
                          {formatWaitingTransactions(
                            reviewCounts.waiting,
                            reviewCounts.waitingUntil,
                          )}
                          .
                        </AlertTitle>{' '}
                        <AlertDescription>{WAITING_MEANWHILE}.</AlertDescription>
                        <AlertAction>
                          {tab === 'all' && (
                            <Button variant='outline' size='sm' onClick={() => showTab('waiting')}>
                              Show
                            </Button>
                          )}
                          <Button
                            variant='ghost'
                            size='icon'
                            aria-label='Close'
                            className='size-8'
                            onClick={() =>
                              dismissWaitingNote(
                                reviewCounts.waitingLast ?? reviewCounts.waitingUntil!,
                              )
                            }
                          >
                            <X aria-hidden='true' />
                          </Button>
                        </AlertAction>
                      </Alert>
                    )}
                    {list}
                  </div>
                </TabsContent>
                {/* In the flow after the rows, so scrolled to the end the last one sits above it; the negative margin
                    reaches over AppBodyLayout's bottom margin, so it stays on the window's edge there too. On phones it
                    tucks under the tab bar's 1px top border: edge to edge, subpixel rounding at fractional device
                    pixel ratios leaves a hairline the rows show through. */}
                {showTotals && picked === 0 && (
                  <div
                    ref={footerClearance}
                    className='@container sticky bottom-0 z-20 -mx-4 mt-4 -mb-8 flex min-h-11 items-center border-t bg-background px-4 py-2.5 max-md:bottom-[calc(--spacing(14)+env(safe-area-inset-bottom))] max-md:-mb-[calc(--spacing(6)+1px)] [@media(max-height:30rem)]:static'
                    data-testid='transactions-totals-footer'
                  >
                    <SummaryStrip {...totalsProps} />
                  </div>
                )}
              </Tabs>
            )}
          </div>
        </AppBodyLayout>
      </div>
      {/* Beside the list, which narrows for it, from the top of the window to the bottom; a link to one row opens it whatever the list holds. */}
      {panelOpen && (
        <aside
          aria-label={bulkStep ? 'Change category' : 'Transaction details'}
          className='fixed inset-y-0 right-0 z-40 flex w-80 animate-in flex-col border-l bg-card duration-200 slide-in-from-right motion-reduce:animate-none xl:w-104'
        >
          {bulkStep ? (
            <div className='flex min-h-0 flex-1 flex-col overflow-hidden'>{bulkStep}</div>
          ) : (
            transactionId && (
              <DetailsRail transactionId={transactionId} onClose={() => closeTransaction(false)} />
            )
          )}
        </aside>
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
        <ToCheckOneByOne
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

function countOtherFilters(filters: ReturnType<typeof useBankTransactionLedger>['filters']) {
  return (
    CHIP_FILTER_KEYS.filter((key) => {
      const value = filters[key];
      return Array.isArray(value) ? value.length > 0 : Boolean(value);
    }).length + (filters.search?.trim() ? 1 : 0)
  );
}

/**
 * The open row's details beside the list. They never cover it; Escape closes them unless something inside handled
 * it first (an open menu, or the "update other transactions" step).
 */
function DetailsRail({transactionId, onClose}: {transactionId: string; onClose: () => void}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <div
      data-testid='bank-transaction-inspector'
      className='flex min-h-0 flex-1 flex-col overflow-hidden'
    >
      <BankTransactionDetailsPanel transactionId={transactionId} onClose={onClose} focusOnOpen />
    </div>
  );
}

function useFooterClearance() {
  return useCallback((footer: HTMLElement | null) => {
    if (!footer) return;
    const root = document.documentElement;
    const update = () => {
      root.style.scrollPaddingBottom = `${footer.offsetHeight + (parseFloat(getComputedStyle(footer).bottom) || 0)}px`;
    };
    const observer = new ResizeObserver(update);
    observer.observe(footer);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      root.style.scrollPaddingBottom = '';
    };
  }, []);
}

function useScrolledAbove() {
  const [above, setAbove] = useState(false);
  const ref = useCallback((marker: HTMLElement | null) => {
    if (!marker) return;
    const observer = new IntersectionObserver(([entry]) =>
      setAbove(entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0)),
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, []);
  return [ref, above] as const;
}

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
  useEffect(() => {
    const next = input.trim() || undefined;
    if (next === search) return;
    const timeoutId = window.setTimeout(
      () => void navigate({search: (prev) => ({...prev, search: next})}),
      300,
    );
    return () => window.clearTimeout(timeoutId);
  }, [search, navigate, input]);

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
      className='h-12 sm:h-8'
      data-testid='bank-transactions-search'
    />
  );
}

function LedgerSkeleton() {
  return (
    <div className='grid gap-5' aria-busy='true'>
      <LoadingLabel>Loading transactions</LoadingLabel>
      {[3, 5].map((count, index) => (
        <div key={index} className='grid gap-1.5' aria-hidden='true'>
          <Bone className='mx-1 h-3 w-24 rounded-sm' />
          <ul className='divide-y divide-border/60 overflow-hidden rounded-lg border bg-card'>
            <TileRowsSkeleton count={count} />
          </ul>
        </div>
      ))}
    </div>
  );
}
