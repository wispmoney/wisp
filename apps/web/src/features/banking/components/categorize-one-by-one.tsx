import {useInfiniteQuery} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionsResponse,
} from '@wisp/contracts';
import {ChevronLeft, ChevronRight, CircleCheck, X} from 'lucide-react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {rateLimitDescription} from '@/components/shared/load-failure';
import {LoadErrorState} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Dialog, DialogContent, DialogDescription, DialogTitle} from '@/components/ui/dialog';
import {Progress} from '@/components/ui/progress';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Sheet, SheetContent, SheetDescription, SheetTitle} from '@/components/ui/sheet';
import {Skeleton} from '@/components/ui/skeleton';
import {useHasRail} from '@/hooks/use-has-rail';
import {NativeScrollContext} from '@/hooks/use-native-scroll';
import {api, wasToasted} from '@/utils/api';

import {usePreviewBankTransactionCategory} from '../api/use-preview-bank-transaction-category';
import {useUpdateBankTransactionCategory} from '../api/use-update-bank-transaction-category';
import {
  formatBankTransactionCompactDate,
  resolveBankTransactionAccountLabel,
  resolveBankTransactionDisplayTitle,
} from '../utils/formatters';
import {BankTransactionCategoryChoices} from './bank-transaction-category-choices';
import type {CategoryDraft} from './bank-transaction-category-draft';
import {BankTransactionCategoryImpactStep} from './bank-transaction-category-impact';
import {MerchantLogoTile} from './merchant-logo-tile';

/** Rows loaded at a time; the next ones load when the walk reaches the end of these. */
const QUEUE_SIZE = 100;

type Batch = {rows: BankTransaction[]; remaining: number; sortedBefore: number};

type Walked = {sorted: string[]; skipped: string[]};

/**
 * The next rows of the list that the walk has not reached. Sorted rows leave the list and skipped ones stay, newest
 * first, so they start after the skipped ones; a page holding only rows already reached moves on to the next.
 */
async function loadBatch(list: CategorizeList, {sorted, skipped}: Walked): Promise<Batch> {
  const reached = new Set([...sorted, ...skipped]);
  for (let pageIndex = Math.floor(skipped.length / QUEUE_SIZE); ; pageIndex++) {
    const page = await api.get<BankTransactionsResponse>(
      `/bank-transactions?${new URLSearchParams({
        [`filter[${list}]`]: 'true',
        'pagination[pageIndex]': String(pageIndex),
        'pagination[pageSize]': String(QUEUE_SIZE),
      })}`,
    );
    const rows = page.transactions.filter(({id}) => !reached.has(id));
    if (rows.length > 0 || (pageIndex + 1) * QUEUE_SIZE >= page.total)
      return {rows, remaining: page.total, sortedBefore: sorted.length};
  }
}

/** The rows the walk goes through: the uncategorized ones, or the ones waiting for the AI. */
export type CategorizeList = 'uncategorized' | 'waiting';

type Trail = {ids: string[]; doneBefore: number[]; at: number | null};

export function CategorizeOneByOne({list, onClose}: {list: CategorizeList; onClose: () => void}) {
  const [sorted, setSorted] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [trail, setTrail] = useState<Trail>({ids: [], doneBefore: [], at: null});
  const [given, setGiven] = useState<Record<string, BankTransactionCategory>>({});
  // Read when the next rows load, once the walk has reached every row loaded before them.
  const walkedRef = useRef<Walked>({sorted, skipped});
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- the rows reached so far shape only the next batch, not which query this is
  const queue = useInfiniteQuery({
    // Outside the transaction lists' keys, so a saved category doesn't reshuffle the rows mid-walk.
    queryKey: ['categorize-one-by-one', list],
    queryFn: () => loadBatch(list, walkedRef.current),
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
  const walkState = () => {
    if (queue.isPending) return <WalkSkeleton />;
    if (queue.isError)
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load the transactions to categorize"
          error={queue.error}
          onRetry={() => void (isFetchNextPageError ? fetchNextPage() : queue.refetch())}
        />
      );
    if (hasNextPage) return <WalkSkeleton />;
    return (
      <section aria-label='All done' className='grid justify-items-center gap-3 pt-12 text-center'>
        <CircleCheck aria-hidden='true' className='size-10 text-success' />
        <h2 className='text-section-title'>All done</h2>
        <p className='text-body text-muted-foreground'>
          {sorted.length.toLocaleString()} sorted
          {skipped.length > 0 && ` · ${skipped.length.toLocaleString()} skipped, still ${list}`}
        </p>
        <Button className='mt-3' onClick={onClose}>
          Back to Transactions
        </Button>
      </section>
    );
  };
  const body = (
    <>
      <header className='grid shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1 py-1.5 pr-2 pl-4'>
        <Title className='text-body font-medium'>Categorize</Title>
        <span
          className='pr-1 numeric text-body-small text-muted-foreground'
          data-testid='one-by-one-progress'
        >
          {current && `${position + 1} of ${total}`}
        </span>
        <Button
          variant='quiet'
          size={desktop ? 'corner' : 'cornerSheet'}
          aria-label='Close Categorize'
          onClick={onClose}
        >
          <X aria-hidden='true' />
        </Button>
      </header>
      <Description className='sr-only'>
        Choose a category for each transaction, or skip it.
      </Description>
      <Progress
        aria-hidden='true'
        value={Math.min(position, total)}
        max={Math.max(total, 1)}
        size='edge'
        className='shrink-0'
      />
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
        <WalkStateScroll desktop={desktop}>{walkState()}</WalkStateScroll>
      )}
    </>
  );

  return desktop ? (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-testid='categorize-one-by-one'
        closeButton={false}
        ownScroll
        // The walk takes the focus itself, not Close: ← and → would otherwise light Close's focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        className='flex h-184 max-w-md flex-col gap-0 overflow-hidden p-0 outline-none'
      >
        {body}
      </DialogContent>
    </Dialog>
  ) : (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side='bottom'
        data-testid='categorize-one-by-one'
        closeButton={false}
        className='inset-y-0 flex h-dvh max-h-dvh flex-col gap-0 rounded-none border-0 p-0 pb-[env(safe-area-inset-bottom)]'
      >
        <NativeScrollContext.Provider value>{body}</NativeScrollContext.Provider>
      </SheetContent>
    </Sheet>
  );
}

/** The row and the categories' shape while rows load, so the first one lands without the page moving. */
function WalkSkeleton() {
  return (
    <div role='status' aria-label='Loading transactions to categorize' className='grid gap-4'>
      <Skeleton className='h-12 w-full rounded-md' />
      <div className='grid gap-1'>
        {Array.from({length: 10}, (_, index) => (
          <Skeleton key={index} className='h-9 rounded-md max-md:h-11' />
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
  given?: BankTransactionCategory;
  onSorted: (ids: string[], category: BankTransactionCategory, rechecked: string[]) => void;
  onNext: () => void;
  onBack?: () => void;
  desktop: boolean;
}) {
  const {previewBankTransactionCategory, isPending: isChecking} =
    usePreviewBankTransactionCategory();
  const {updateBankTransactionCategory, isPending: isSaving} = useUpdateBankTransactionCategory();
  const [picked, setPicked] = useState<BankTransactionCategory | null>(given ?? null);
  const [asked, setAsked] = useState<CategoryDraft | null>(null);
  const title = resolveBankTransactionDisplayTitle(transaction);
  const busy = isChecking || isSaving;
  const canBack = !busy && !!onBack && !asked;
  const canNext = !busy && !asked;
  // The AI's suggestions are for a row nobody has sorted yet.
  const suggested = given ? [] : transaction.categorySuggestions;

  const saveAlone = async (category: BankTransactionCategory) => {
    try {
      await updateBankTransactionCategory({
        id: transaction.id,
        category,
        applyToTransactionIds: [],
      });
      onSorted([transaction.id], category, []);
    } catch {
      // The mutation toast reports the error; the row stays so the owner can try again.
      setPicked(given ?? null);
    }
  };

  const pick = (category: BankTransactionCategory) => {
    if (category === given) {
      onNext();
      return;
    }
    setPicked(category);
    previewBankTransactionCategory(
      {id: transaction.id, category},
      {
        onSuccess: (impact) => {
          if (impact.transactions.length > 0) setAsked({category, impact});
          else void saveAlone(category);
        },
        onError: (error) => {
          setPicked(given ?? null);
          if (!wasToasted(error)) {
            toast.error("Couldn't preview the category changes. Nothing was saved. Try again.", {
              description: rateLimitDescription(error),
            });
          }
        },
      },
    );
  };

  // ← and → step back and on, unless a field or a menu has the keys.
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
  });

  const statusText = () => {
    if (isChecking) return 'Checking other transactions…';
    if (isSaving) return 'Saving…';
    return '';
  };

  return (
    <>
      <section
        aria-labelledby='one-by-one-title'
        className='shrink-0 border-b border-border/60 px-4 py-3'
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
        {transaction.description && (
          <p
            data-testid='one-by-one-description'
            className='mt-2 line-clamp-2 text-body-small wrap-anywhere text-muted-foreground'
          >
            {transaction.description}
          </p>
        )}
      </section>
      {asked ? (
        <BankTransactionCategoryImpactStep
          transaction={{...transaction, category: given ?? transaction.category}}
          draft={asked}
          onSaved={(applied) => {
            if (asked.impact.action === 'RECHECK')
              onSorted([transaction.id], asked.category, applied);
            else onSorted([transaction.id, ...applied], asked.category, []);
          }}
          onCancel={() => {
            setAsked(null);
            setPicked(given ?? null);
          }}
        />
      ) : (
        <>
          <div role='group' aria-label='Categories' className='flex min-h-0 flex-1 flex-col'>
            <BankTransactionCategoryChoices
              selected={picked}
              onPick={pick}
              suggested={suggested}
              suggestionKeys={desktop}
              incomeFirst={transaction.direction === 'INCOME'}
              pending={busy ? picked : null}
              disabled={busy}
              scroller={desktop ? 'area' : 'native'}
              className='min-h-0 flex-1'
            />
          </div>
          <p role='status' className='sr-only'>
            {statusText()}
          </p>
          <footer className='grid shrink-0 grid-cols-2 gap-2 border-t border-border/60 p-3'>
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
          </footer>
        </>
      )}
    </>
  );
}

function WalkStateScroll({desktop, children}: {desktop: boolean; children: ReactNode}) {
  return desktop ? (
    <ScrollArea type='auto' className='min-h-0 flex-1'>
      <div className='p-4'>{children}</div>
    </ScrollArea>
  ) : (
    <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-4'>{children}</div>
  );
}
