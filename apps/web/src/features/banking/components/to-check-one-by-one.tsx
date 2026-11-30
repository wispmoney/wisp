import {useInfiniteQuery} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryImpact,
  BankTransactionsResponse,
} from '@wisp/contracts';
import {ChevronLeft, ChevronRight, CircleAlert, CircleCheck, LoaderCircle, X} from 'lucide-react';
import {type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {PendingLabel} from '@/components/shared/pending-label';
import {LoadErrorState} from '@/components/shared/state-message';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Dialog, DialogContent, DialogDescription, DialogTitle} from '@/components/ui/dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Sheet, SheetContent, SheetDescription, SheetTitle} from '@/components/ui/sheet';
import {Skeleton} from '@/components/ui/skeleton';
import {useHasRail} from '@/hooks/use-has-rail';
import {api, wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {usePreviewBankTransactionCategory} from '../api/use-preview-bank-transaction-category';
import {useUpdateBankTransactionCategory} from '../api/use-update-bank-transaction-category';
import {
  BANK_TRANSACTION_CATEGORY_META,
  CATEGORY_GROUP_LABEL,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '../utils/bank-transaction-category-meta';
import {
  formatBankTransactionCompactDate,
  resolveBankTransactionAccountLabel,
  resolveBankTransactionDisplayTitle,
} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {MerchantLogoTile} from './merchant-logo-tile';

/** Rows loaded at a time; the next ones load when the walk reaches the end of these. */
const QUEUE_SIZE = 100;

/** The rows still to check that the walk has not reached, and how many rows To check held when they loaded. */
type Batch = {rows: BankTransaction[]; remaining: number; sortedBefore: number};

type Walked = {sorted: string[]; skipped: string[]};

/**
 * The next rows to check that the walk has not reached. Sorted rows leave To check and skipped ones stay, newest
 * first, so they start after the skipped ones; a page holding only rows already reached moves on to the next.
 */
async function loadBatch({sorted, skipped}: Walked): Promise<Batch> {
  const reached = new Set([...sorted, ...skipped]);
  for (let pageIndex = Math.floor(skipped.length / QUEUE_SIZE); ; pageIndex++) {
    const page = await api.get<BankTransactionsResponse>(
      `/bank-transactions?${new URLSearchParams({
        'filter[needsAttention]': 'true',
        'pagination[pageIndex]': String(pageIndex),
        'pagination[pageSize]': String(QUEUE_SIZE),
      })}`,
    );
    const rows = page.transactions.filter(({id}) => !reached.has(id));
    if (rows.length > 0 || (pageIndex + 1) * QUEUE_SIZE >= page.total)
      return {rows, remaining: page.total, sortedBefore: sorted.length};
  }
}

type Asked = {category: BankTransactionCategory; impact: BankTransactionCategoryImpact};

/**
 * Every category, in the groups the other pickers use. Money coming in leads with Money in and Transfers; money going
 * out with the everyday categories.
 */
function categoryGroups(direction: BankTransaction['direction']) {
  const groups = groupCategories(PICKABLE_CATEGORIES);
  if (direction !== 'INCOME') return groups;
  return [...groups.filter((group) => group.label), ...groups.filter((group) => !group.label)];
}

/** Where the walk stands: each card passed in order, how many rows were done when it showed, and the one revisited. */
type Trail = {ids: string[]; doneBefore: number[]; at: number | null};

/**
 * Checking the To check rows one at a time, full screen on a phone and a dialog on a desktop: "1 of 12", every category as a tile, the choice to update the
 * payee's other transactions, Previous and Skip, and a done state. It goes on until no row waits that it has not
 * reached; a skipped row stays in To check. Previous returns to a passed row, showing the category it was given.
 */
export function ToCheckOneByOne({onClose}: {onClose: () => void}) {
  const [sorted, setSorted] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [trail, setTrail] = useState<Trail>({ids: [], doneBefore: [], at: null});
  const [given, setGiven] = useState<Record<string, BankTransactionCategory>>({});
  // Read when the next rows load, once the walk has reached every row loaded before them.
  const walkedRef = useRef<Walked>({sorted, skipped});
  // The rows reached so far shape only the next batch, not which query this is.
  // eslint-disable-next-line @tanstack/query/exhaustive-deps
  const queue = useInfiniteQuery({
    // Outside the transaction lists' keys, so a saved category doesn't reshuffle the rows mid-walk.
    queryKey: ['to-check-one-by-one'],
    queryFn: () => loadBatch(walkedRef.current),
    initialPageParam: 0,
    // A batch with no rows means none is left that the walk has not reached.
    getNextPageParam: (last, batches) => (last.rows.length > 0 ? batches.length : undefined),
    staleTime: Infinity,
    gcTime: 0,
  });
  const batches = queue.data?.pages ?? [];
  const rows = batches.flatMap((batch) => batch.rows);
  const latest = batches[batches.length - 1] as Batch | undefined;
  const total = latest ? latest.sortedBefore + latest.remaining : 0;
  const done = sorted.length + skipped.length;
  const next = rows.find(({id}) => !sorted.includes(id) && !skipped.includes(id));
  const revisited =
    trail.at === null ? undefined : rows.find(({id}) => id === trail.ids[trail.at!]);
  const current = revisited ?? next;
  const position = trail.at === null ? done : trail.doneBefore[trail.at];
  const {hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage} = queue;
  useEffect(() => {
    walkedRef.current = {sorted, skipped};
    // A failed load waits for Try again.
    if (!current && hasNextPage && !isFetchingNextPage && !isFetchNextPageError)
      void fetchNextPage();
  }, [
    sorted,
    skipped,
    current,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  ]);

  /** Moves past the card on screen: on to the next passed one when revisiting, else to the next row to check. */
  const pass = (id: string) =>
    setTrail((walk) =>
      walk.at !== null
        ? {...walk, at: walk.at + 1 < walk.ids.length ? walk.at + 1 : null}
        : {ids: [...walk.ids, id], doneBefore: [...walk.doneBefore, done], at: null},
    );
  const back = () => setTrail((walk) => ({...walk, at: (walk.at ?? walk.ids.length) - 1}));

  const desktop = useHasRail();
  const Title = desktop ? DialogTitle : SheetTitle;
  const Description = desktop ? DialogDescription : SheetDescription;
  const body = (
    <>
      <header className='grid shrink-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center border-b px-2 py-1'>
        <Button
          variant='ghost'
          size='icon'
          className='size-11'
          aria-label='Close one by one'
          onClick={onClose}
        >
          <X aria-hidden='true' />
        </Button>
        <Title className='text-center text-body font-medium' data-testid='one-by-one-progress'>
          {current ? `${position + 1} of ${total}` : 'To check'}
        </Title>
      </header>
      <Description className='sr-only'>
        Choose a category for each transaction to check, or skip it.
      </Description>
      <div className='h-1 shrink-0 bg-muted' aria-hidden='true'>
        <div
          className='h-full bg-primary transition-[width] duration-200 motion-reduce:transition-none'
          style={{width: `${total > 0 ? Math.min(position / total, 1) * 100 : 0}%`}}
        />
      </div>
      {current ? (
        <CheckCard
          key={current.id}
          transaction={current}
          given={given[current.id]}
          onSorted={(ids, category, rechecked) => {
            // Rows "update others" settled or sent back to the AI leave the walk too, skipped ones included.
            const settled = [...ids, ...rechecked];
            setSorted((sortedIds) => [
              ...sortedIds,
              ...rows
                .filter(({id}) => settled.includes(id) && !sortedIds.includes(id))
                .map(({id}) => id),
            ]);
            setSkipped((passed) => passed.filter((id) => !settled.includes(id)));
            // Every row the save gave the category shows it when Previous returns to it; a re-checked one keeps the
            // category it had until the AI decides.
            setGiven((categories) => ({
              ...categories,
              ...Object.fromEntries(ids.map((id) => [id, category])),
            }));
            pass(current.id);
          }}
          onNext={() => {
            if (trail.at === null) setSkipped((ids) => [...ids, current.id]);
            pass(current.id);
          }}
          onBack={(trail.at ?? trail.ids.length) > 0 ? back : undefined}
          desktop={desktop}
        />
      ) : (
        <WalkStateScroll desktop={desktop}>
          {queue.isPending ? (
            <WalkSkeleton />
          ) : queue.isError ? (
            <LoadErrorState
              size='section'
              title="Couldn't load transactions to check"
              error={queue.error}
              onRetry={() => void (isFetchNextPageError ? fetchNextPage() : queue.refetch())}
            />
          ) : hasNextPage ? (
            <WalkSkeleton />
          ) : (
            <section
              aria-label='All checked'
              className='grid justify-items-center gap-3 pt-12 text-center'
            >
              <CircleCheck aria-hidden='true' className='size-10 text-success' />
              <h2 className='text-section-title'>All checked</h2>
              <p className='text-body text-muted-foreground'>
                {sorted.length.toLocaleString()} sorted
                {skipped.length > 0 &&
                  ` · ${skipped.length.toLocaleString()} skipped, still in To check`}
              </p>
              <Button className='mt-3' onClick={onClose}>
                Back to Transactions
              </Button>
            </section>
          )}
        </WalkStateScroll>
      )}
    </>
  );

  // On a desktop the walk is a dialog over the list, its card fixed above the categories that scroll; on a phone it
  // fills the screen.
  return desktop ? (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-testid='to-check-one-by-one'
        closeButton={false}
        ownScroll
        // The walk takes the focus itself, not Close: ← and → would otherwise light Close's focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        className='flex h-184 max-w-3xl flex-col gap-0 overflow-hidden p-0 outline-none'
      >
        {body}
      </DialogContent>
    </Dialog>
  ) : (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side='bottom'
        data-testid='to-check-one-by-one'
        closeButton={false}
        className='inset-y-0 flex h-dvh max-h-dvh flex-col gap-0 rounded-none border-0 p-0 pb-[env(safe-area-inset-bottom)]'
      >
        {body}
      </SheetContent>
    </Sheet>
  );
}

/** The card and the tiles' shape while rows load, so the first card lands without the page moving. */
function WalkSkeleton() {
  return (
    <div role='status' aria-label='Loading transactions to check' className='grid gap-4'>
      <Skeleton className='h-18 w-full rounded-lg' />
      <div className='grid grid-cols-2 gap-2'>
        {Array.from({length: 12}, (_, index) => (
          <Skeleton key={index} className='h-12 rounded-md' />
        ))}
      </div>
    </div>
  );
}

function CheckCard({
  transaction,
  given,
  onSorted,
  onNext,
  onBack,
  desktop,
}: {
  transaction: BankTransaction;
  /** The category the walk already gave this row, when Previous returned to it. */
  given?: BankTransactionCategory;
  /** Called with the ids the save settled (this row and any others it updated) and the category. */
  onSorted: (ids: string[], category: BankTransactionCategory, rechecked: string[]) => void;
  /** Skip for now, or Next past a row the walk already sorted. */
  onNext: () => void;
  onBack?: () => void;
  /** In the desktop dialog: three tiles a row under a card that stays put, and ← and → for Previous and Skip. */
  desktop: boolean;
}) {
  const {previewBankTransactionCategory, isPending: isChecking} =
    usePreviewBankTransactionCategory();
  const {updateBankTransactionCategory, isPending: isSaving} = useUpdateBankTransactionCategory();
  const [picked, setPicked] = useState<BankTransactionCategory | null>(given ?? null);
  const [asked, setAsked] = useState<Asked | null>(null);
  // A save answered from the question that failed: the question stays open with the failure, to try again.
  const [failed, setFailed] = useState(false);
  const pickedRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  // The question's drawer covers the foot of the screen; the list makes room under it while it shows.
  const [drawerHeight, setDrawerHeight] = useState(0);
  const title = resolveBankTransactionDisplayTitle(transaction);
  const busy = isChecking || isSaving;
  const canBack = !busy && !!onBack && !asked;
  const canNext = !busy && !asked;

  // ← and → step back and on, unless a menu, field or the payee question has the keys.
  useEffect(() => {
    if (!desktop) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if ((event.target as Element | null)?.closest('input, textarea, select, [role="menu"]'))
        return;
      if (event.key === 'ArrowLeft' && canBack) {
        event.preventDefault();
        onBack?.();
      } else if (event.key === 'ArrowRight' && canNext) {
        event.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [desktop, canBack, canNext, onBack, onNext]);

  // The tile the question asks about stays in sight above the question; the list moves only when it would be covered.
  // In the dialog the categories' own box makes room for the question, so the tile only has to stay inside it.
  useEffect(() => {
    const tile = pickedRef.current;
    if (!asked || drawerHeight === 0 || !tile) return;
    if (desktop) {
      tile.scrollIntoView({block: 'nearest'});
      return;
    }
    const covered = tile.getBoundingClientRect().bottom - (window.innerHeight - drawerHeight - 8);
    if (covered > 0) listRef.current?.scrollBy({top: covered});
  }, [asked, drawerHeight, desktop]);

  /** Takes the question back without saving: the row keeps the category it had, if any. */
  const dismiss = () => {
    setAsked(null);
    setFailed(false);
    setPicked(given ?? null);
  };

  const save = async (
    category: BankTransactionCategory,
    applyToTransactionIds: string[],
    recheck = false,
  ) => {
    // Answered from the open question, a failure shows there; a tile saved straight away toasts it.
    const fromQuestion = asked !== null;
    setFailed(false);
    try {
      await updateBankTransactionCategory(
        {id: transaction.id, category, applyToTransactionIds},
        {inline: fromQuestion},
      );
      if (recheck) onSorted([transaction.id], category, applyToTransactionIds);
      else onSorted([transaction.id, ...applyToTransactionIds], category, []);
    } catch (error) {
      // The row stays so the owner can try again.
      if (fromQuestion && !wasToasted(error)) setFailed(true);
    }
  };

  const pick = (category: BankTransactionCategory) => {
    // The question's own tile again takes the question back; the category it already had moves on.
    if (asked && category === picked) {
      dismiss();
      return;
    }
    if (!asked && category === given) {
      onNext();
      return;
    }
    setPicked(category);
    setAsked(null);
    setFailed(false);
    previewBankTransactionCategory(
      {id: transaction.id, category},
      {
        onSuccess: (impact) => {
          if (impact.transactions.length > 0) setAsked({category, impact});
          else void save(category, []);
        },
        onError: (error) => {
          setPicked(given ?? null);
          if (!wasToasted(error)) {
            toast.error('Category changes could not be previewed. Nothing was saved. Try again.');
          }
        },
      },
    );
  };

  const option = (category: BankTransactionCategory) => {
    const pressed = picked === category;
    return (
      <button
        key={category}
        ref={pressed ? pickedRef : undefined}
        type='button'
        data-category-tile=''
        disabled={busy}
        aria-pressed={pressed}
        onClick={() => pick(category)}
        className='grid min-h-12 min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-left text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring enabled:hover:bg-accent/50 disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:opacity-100 max-[360px]:grid-cols-1 max-[360px]:content-start max-[360px]:gap-1 max-[360px]:py-2'
      >
        {/* The tile shows the wait in its icon's place, so nothing else on the screen moves. Below 360px the icon sits
            over the label, so a long name keeps its whole words. */}
        {pressed && busy && !asked ? (
          <span className='grid size-6 place-items-center'>
            <LoaderCircle
              aria-hidden='true'
              className='size-4 animate-spin text-muted-foreground'
            />
          </span>
        ) : (
          <BankTransactionCategoryIcon category={category} className='size-6' />
        )}
        <span className='min-w-0 leading-tight'>
          {BANK_TRANSACTION_CATEGORY_META[category].label}
        </span>
      </button>
    );
  };

  const others = asked?.impact.transactions.length ?? 0;
  const pickedLabel = picked ? BANK_TRANSACTION_CATEGORY_META[picked].label : '';
  const word = transaction.direction === 'INCOME' ? 'transaction' : 'payment';
  const noun = `${word}${others === 1 ? '' : 's'}`;
  const sameName = asked?.impact.transactions.every(
    (row) => row.displayDescription === transaction.displayDescription,
  );

  const card = (
    <section
      aria-labelledby='one-by-one-title'
      className='grid gap-3 rounded-lg border bg-card p-4'
      data-testid='one-by-one-card'
    >
      <div className='grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3'>
        <MerchantLogoTile transaction={transaction} />
        <div className='min-w-0'>
          <h2 id='one-by-one-title' className='truncate text-body font-medium'>
            {title}
          </h2>
          <p className='truncate text-body-small text-muted-foreground'>
            {formatBankTransactionCompactDate(transaction.date)} ·{' '}
            {resolveBankTransactionAccountLabel(transaction)}
          </p>
        </div>
        <span className='text-body'>
          <CurrencyAmount amount={Number(transaction.amount)} currency={transaction.currency} />
        </span>
      </div>
      {transaction.description &&
        (desktop ? (
          // Above the categories in the dialog, a long description scrolls in its own box so they keep their room.
          <ScrollArea
            type='auto'
            data-testid='one-by-one-description'
            className='grid grid-cols-1 rounded-md bg-muted [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:max-h-28'
          >
            <p className='px-3 py-2 font-mono text-label wrap-anywhere text-muted-foreground'>
              {transaction.description}
            </p>
          </ScrollArea>
        ) : (
          <p className='rounded-md bg-muted px-3 py-2 font-mono text-label wrap-anywhere text-muted-foreground'>
            {transaction.description}
          </p>
        ))}
    </section>
  );
  const categories = (
    <>
      <div role='group' aria-label='Categories' className='grid gap-3'>
        {categoryGroups(transaction.direction).map((group) => (
          <div key={group.label ?? 'categories'} className='grid gap-2'>
            {group.label && (
              <p aria-hidden='true' className={CATEGORY_GROUP_LABEL}>
                {group.label}
              </p>
            )}
            <div className={cn('grid gap-2', desktop ? 'grid-cols-3' : 'grid-cols-2')}>
              {group.categories.map(option)}
            </div>
          </div>
        ))}
      </div>
      <p role='status' className='sr-only'>
        {isChecking ? 'Checking other transactions…' : isSaving ? 'Saving…' : ''}
      </p>
    </>
  );

  return (
    <>
      <div
        ref={listRef}
        className={
          desktop
            ? 'flex min-h-0 flex-1 flex-col'
            : 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-4'
        }
        // In the dialog the question also covers the foot under the categories, so they give up only the rest.
        style={
          asked
            ? {
                paddingBottom: desktop ? Math.max(0, drawerHeight - footerHeight) : drawerHeight,
              }
            : undefined
        }
        // A tap anywhere but a tile takes the question back; a tile asks again or takes it back itself.
        onPointerDownCapture={(event) => {
          if (asked && !(event.target as Element).closest('[data-category-tile]')) dismiss();
        }}
      >
        {desktop ? (
          // The card stays at the top; only the categories under it scroll.
          <>
            <div className='shrink-0 px-4 pt-4'>{card}</div>
            <ScrollArea type='auto' className='min-h-0 flex-1'>
              <div className='grid gap-4 p-4'>{categories}</div>
            </ScrollArea>
          </>
        ) : (
          <div className='grid gap-4'>
            {card}
            {categories}
          </div>
        )}
      </div>
      <footer
        ref={(node) => setFooterHeight(node?.offsetHeight ?? 0)}
        className='shrink-0 border-t bg-background p-3'
      >
        <div className='grid grid-cols-2 gap-2'>
          <Button
            variant='ghost'
            disabled={!canBack}
            onClick={onBack}
            aria-keyshortcuts={desktop ? 'ArrowLeft' : undefined}
          >
            <ChevronLeft aria-hidden='true' />
            Previous
          </Button>
          <Button
            variant='ghost'
            disabled={!canNext}
            onClick={onNext}
            aria-keyshortcuts={desktop ? 'ArrowRight' : undefined}
          >
            {given ? 'Next' : 'Skip for now'}
            <ChevronRight aria-hidden='true' />
          </Button>
        </div>
      </footer>
      {asked && picked && (
        <QuestionPanel
          question={
            asked.impact.action === 'RECHECK'
              ? `Let AI re-check ${others} other ${sameName ? `${title} ` : ''}${noun}?`
              : `Also put ${others} other ${sameName ? `${title} ` : ''}${noun} in ${pickedLabel}?`
          }
          // The preview lists the newest matches only; the rail's step says the same.
          note={
            asked.impact.total > others
              ? `The ${(asked.impact.total - others).toLocaleString()} older ones stay as they are.`
              : undefined
          }
          onHeight={setDrawerHeight}
          onDismiss={isSaving ? undefined : dismiss}
          desktop={desktop}
        >
          {failed && (
            <Alert variant='destructive' role='alert' className='mb-3'>
              <CircleAlert aria-hidden='true' />
              <AlertDescription>The category could not be saved. Try again.</AlertDescription>
            </Alert>
          )}
          <div className='grid grid-cols-2 gap-2'>
            <Button
              variant='outline'
              disabled={isSaving}
              onClick={() => void save(asked.category, [])}
            >
              Just this one
            </Button>
            <Button
              disabled={isSaving}
              onClick={() =>
                void save(
                  asked.category,
                  asked.impact.transactions.map(({id}) => id),
                  asked.impact.action === 'RECHECK',
                )
              }
            >
              {isSaving ? (
                <PendingLabel>Saving…</PendingLabel>
              ) : asked.impact.action === 'RECHECK' ? (
                `Re-check ${others}`
              ) : (
                `All ${others + 1}`
              )}
            </Button>
          </div>
        </QuestionPanel>
      )}
    </>
  );
}

/** How far down a swipe has to go before letting go closes the question. */
const SWIPE_TO_CLOSE_PX = 72;

/**
 * The payee question, drawn like a drawer over the foot of the walk. It is not modal: the tiles above stay live, so
 * another category asks again. A tap outside it, a swipe down from anywhere but its buttons, and Escape close it;
 * Escape closes only it, not the walk.
 */
function QuestionPanel({
  question,
  note,
  onHeight,
  onDismiss,
  desktop,
  children,
}: {
  question: string;
  note?: string;
  onHeight: (height: number) => void;
  /** Absent while a save is on its way. */
  onDismiss?: () => void;
  /** In the desktop dialog it rises over the dialog's foot, with no handle to drag. */
  desktop: boolean;
  children: React.ReactNode;
}) {
  const [drag, setDrag] = useState<{startY: number; dy: number} | null>(null);
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  });
  const measure = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return onHeight(0);
      // The question takes focus, so a screen reader reads it as it opens.
      node.focus({preventScroll: true});
      const observer = new ResizeObserver(() => onHeight(node.offsetHeight));
      observer.observe(node);
      return () => observer.disconnect();
    },
    [onHeight],
  );
  // Before the walk's own Escape, which would close the whole walk. Registered before the question paints, so an
  // Escape pressed as soon as it shows already reaches it.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dismissRef.current) return;
      event.stopPropagation();
      dismissRef.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <section
      ref={measure}
      role='dialog'
      aria-modal='false'
      aria-label={question}
      tabIndex={-1}
      data-testid='one-by-one-others'
      className={cn(
        'absolute inset-x-0 bottom-0 z-10 grid touch-none gap-3 rounded-t-lg border-t bg-background px-4 pb-[calc(--spacing(4)+env(safe-area-inset-bottom))] shadow-lg outline-none',
        !drag &&
          'animate-in transition-transform duration-200 slide-in-from-bottom motion-reduce:animate-none motion-reduce:transition-none',
      )}
      style={drag ? {transform: `translateY(${drag.dy}px)`} : undefined}
      onPointerDown={(event) => {
        if (!onDismiss || (event.target as Element).closest('button')) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({startY: event.clientY, dy: 0});
      }}
      onPointerMove={(event) =>
        drag && setDrag({...drag, dy: Math.max(0, event.clientY - drag.startY)})
      }
      onPointerUp={() => {
        if (drag && drag.dy > SWIPE_TO_CLOSE_PX) onDismiss?.();
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
    >
      {desktop ? (
        <div aria-hidden='true' className='h-1' />
      ) : (
        <div aria-hidden='true' className='mx-auto mt-4 h-2 w-25 rounded-full bg-muted' />
      )}
      <div className='grid gap-0.5'>
        <h2 className='text-body font-medium'>{question}</h2>
        {note && <p className='text-body-small text-muted-foreground'>{note}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * The loading, error and done states: in the app's own scrollbar in the desktop dialog, natively in the phone walk,
 * whose full-screen sheet scrolls like the page.
 */
function WalkStateScroll({desktop, children}: {desktop: boolean; children: ReactNode}) {
  return desktop ? (
    <ScrollArea type='auto' className='min-h-0 flex-1'>
      <div className='p-4'>{children}</div>
    </ScrollArea>
  ) : (
    <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-4'>{children}</div>
  );
}
