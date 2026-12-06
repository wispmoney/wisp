import {BankTransaction} from '@wisp/contracts';
import {ArrowLeft, FileQuestion, X} from 'lucide-react';
import {type MouseEvent, type ReactNode, useEffect, useRef, useState} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Skeleton} from '@/components/ui/skeleton';
import {MerchantPanel} from '@/features/merchants/components/merchant-panel';
import {useIsOnline} from '@/hooks/use-connection';
import {HttpError} from '@/utils/api';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {useGetBankTransaction} from '../api/use-get-bank-transaction';
import {
  formatBankTransactionDate,
  formatBankTransactionType,
  resolveBankTransactionDisplayTitle,
} from '../utils/formatters';
import {type CategoryDraft, CategoryDraftContext} from './bank-transaction-category-draft';
import {BankTransactionCategoryImpactStep} from './bank-transaction-category-impact';
import {BankTransactionDetails} from './bank-transaction-details';
import {MerchantLogoTile} from './merchant-logo-tile';

const SCROLL_AREA =
  'grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:min-h-0 [&>[data-radix-scroll-area-viewport]]:overscroll-contain';

const movementLabel = (transaction: BankTransaction) => {
  if (transaction.financialEventType === 'CURRENCY_EXCHANGE') return 'Currency exchange';
  if (transaction.ownTransfer) return 'Own transfer';
  return formatBankTransactionType(transaction.transactionType);
};

type BankTransactionDetailsPanelProps = {
  transactionId: BankTransaction['id'];
  onClose: () => void;
  /** The heading's element: the phone sheet names its dialog with it. */
  renderTitle?: (title: ReactNode) => ReactNode;
  /** Moves focus to the heading when the panel opens, so the keyboard continues inside it. */
  focusOnOpen?: boolean;
  /**
   * Keeps Close in its corner while the details scroll, on a filled circle so it reads as on top of them. The phone
   * sheet, which also closes by swiping down, lets it scroll away with the summary instead.
   */
  pinClose?: boolean;
  /** A Back in the top-left corner, for details opened from another panel's list. */
  back?: {label: string; onBack: () => void};
  /**
   * Opens another transaction picked inside these details, for a page that keeps its own address for it. Without it,
   * those links open it on Transactions.
   */
  onOpenTransaction?: (id: BankTransaction['id']) => void;
};

/** The transaction a plain left click on a link inside the details opens, if any. */
function pickedTransaction(event: MouseEvent<HTMLElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return null;
  const link = event.target instanceof Element && event.target.closest('a');
  return link ? new URL(link.href).searchParams.get('transactionId') : null;
}

export function BankTransactionDetailsPanel({
  transactionId,
  onClose,
  renderTitle = (title) => title,
  focusOnOpen = false,
  pinClose = true,
  back,
  onOpenTransaction,
}: BankTransactionDetailsPanelProps) {
  const isOnline = useIsOnline();
  const {transaction, isPending, isFetching, isError, error, refetch} = useGetBankTransaction(
    transactionId,
    true,
  );
  const [draft, setDraft] = useState<CategoryDraft | null>(null);
  const [historyMerchantId, setHistoryMerchantId] = useState<string | null>(null);
  const [shownId, setShownId] = useState(transactionId);
  // Another row opened in the panel drops a step started on the previous one.
  if (shownId !== transactionId) {
    setShownId(transactionId);
    setDraft(null);
    setHistoryMerchantId(null);
  }
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnOpen) headingRef.current?.focus({preventScroll: true});
  }, [focusOnOpen, transactionId]);
  // The details stay mounted under the payment history, so Back returns to the same scroll and the same button.
  const historyRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // Safari resets the scroll of a hidden element, so the details' scroll is put back by hand.
  const returnScrollRef = useRef<{viewport: Element; top: number} | null>(null);
  // Another payment picked from the history: its details replace these, and focus goes to their heading.
  const focusHeadingRef = useRef(false);
  useEffect(() => {
    if (historyMerchantId) {
      historyRef.current?.focus({preventScroll: true});
    } else if (focusHeadingRef.current) {
      focusHeadingRef.current = false;
      headingRef.current?.focus();
    } else {
      const scroll = returnScrollRef.current;
      if (scroll) scroll.viewport.scrollTop = scroll.top;
      returnScrollRef.current = null;
      returnFocusRef.current?.focus({preventScroll: true});
      returnFocusRef.current = null;
    }
  }, [historyMerchantId, transactionId]);
  const openHistory = (merchantGroupId: string, from: HTMLElement) => {
    returnFocusRef.current = from;
    const viewport = from.closest('[data-radix-scroll-area-viewport]');
    returnScrollRef.current = viewport && {viewport, top: viewport.scrollTop};
    setHistoryMerchantId(merchantGroupId);
  };
  const dropHistory = () => {
    returnFocusRef.current = null;
    returnScrollRef.current = null;
    setHistoryMerchantId(null);
  };
  // A category picked before the history opened can still ask to move other payments; that step comes first.
  const startDraft = (next: CategoryDraft) => {
    dropHistory();
    setDraft(next);
  };

  const isNotFound = error instanceof HttpError && error.status === 404;
  const isLoading = isPending || (isFetching && !transaction);
  const title = transaction
    ? resolveBankTransactionDisplayTitle(transaction)
    : 'Transaction details';
  const internal = transaction?.cashFlowTreatment === 'INTERNAL';
  const incoming = transaction?.direction === 'INCOME';
  // Past twelve characters ("-€123,456.78") the amount steps down in a narrow rail or sheet, so it stays on one line.
  // Text enlarged beyond that still wraps rather than spill out.
  const longAmount =
    transaction !== undefined &&
    formatCurrency(Number(transaction.amount), transaction.currency).length > 12;

  if (draft && transaction) {
    return (
      <BankTransactionCategoryImpactStep
        transaction={transaction}
        draft={draft}
        onDone={() => setDraft(null)}
      />
    );
  }

  const date = transaction?.transactionDate || transaction?.bookingDate;
  const cornerButton = (
    side: 'left' | 'right',
    label: string,
    onClick: () => void,
    icon: ReactNode,
  ) => (
    <Button
      variant='ghost'
      size='icon'
      className={cn(
        'absolute z-10 text-muted-foreground',
        pinClose ? 'top-3 size-9 rounded-full bg-muted hover:bg-accent' : 'top-2 size-11',
        (pinClose ? {left: 'left-3', right: 'right-3'} : {left: 'left-2', right: 'right-2'})[side],
      )}
      aria-label={label}
      onClick={onClick}
    >
      {icon}
    </Button>
  );
  const closeButton = cornerButton(
    'right',
    'Close transaction details',
    onClose,
    <X aria-hidden='true' />,
  );
  const backButton =
    back &&
    cornerButton('left', `Back to ${back.label}`, back.onBack, <ArrowLeft aria-hidden='true' />);
  const detailsBody = () => {
    if (isLoading)
      return (
        <div role='status' aria-label='Loading bank transaction'>
          <Skeleton className='h-72 w-full bg-muted' />
        </div>
      );
    if (!transaction || (isError && isOnline)) {
      if (isNotFound)
        return (
          <StateMessage
            size='section'
            icon={FileQuestion}
            title='Transaction not found'
            description='It may have been removed, or the link is out of date.'
          >
            <Button variant='outline' size='sm' onClick={onClose}>
              Close
            </Button>
          </StateMessage>
        );
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load this transaction"
          error={error}
          onRetry={refetch}
        />
      );
    }
    return (
      <BankTransactionDetails
        key={transaction.id}
        transaction={transaction}
        onPaymentHistory={openHistory}
      />
    );
  };

  return (
    <CategoryDraftContext.Provider value={startDraft}>
      <div
        className='relative flex min-h-0 flex-1 flex-col'
        onClickCapture={(event) => {
          const picked = pickedTransaction(event);
          if (!onOpenTransaction || !picked || picked === transactionId) return;
          event.preventDefault();
          onOpenTransaction(picked);
        }}
      >
        {pinClose && !historyMerchantId && closeButton}
        {pinClose && !historyMerchantId && backButton}
        <ScrollArea
          // Another payment opened in the panel starts at its own top.
          key={transactionId}
          type='auto'
          data-testid='bank-transaction-inspector-body'
          hidden={historyMerchantId !== null}
          className={SCROLL_AREA}
          aria-busy={isPending || isFetching}
        >
          <div className='@container relative grid gap-5 px-4 pt-6 pb-6'>
            {!pinClose && closeButton}
            {!pinClose && backButton}
            <header className='grid justify-items-center gap-2 px-10 text-center'>
              {transaction && <MerchantLogoTile transaction={transaction} className='size-14' />}
              {renderTitle(
                <h2
                  ref={headingRef}
                  tabIndex={-1}
                  className='mt-1 max-w-full text-section-title leading-snug wrap-anywhere focus-visible:outline-none'
                >
                  {title}
                </h2>,
              )}
              {transaction && (
                <>
                  <p
                    data-testid='bank-transaction-detail-amount'
                    className={cn(
                      'max-w-full numeric text-3xl leading-tight font-medium tracking-tight wrap-anywhere [&>span]:whitespace-normal',
                      longAmount && 'text-xl @[18rem]:text-2xl @[24rem]:text-3xl',
                      incoming && !internal && 'text-success',
                    )}
                  >
                    <CurrencyAmount
                      amount={Number(transaction.amount)}
                      currency={transaction.currency}
                    />
                  </p>
                  <p className='flex flex-wrap justify-center gap-x-1.5 text-body-small text-muted-foreground'>
                    <span>{date ? formatBankTransactionDate(date) : 'Date unavailable'}</span>
                    <span aria-hidden='true'>·</span>
                    <span>{movementLabel(transaction)}</span>
                  </p>
                </>
              )}
            </header>
            {detailsBody()}
          </div>
        </ScrollArea>
        {historyMerchantId && (
          <ScrollArea type='auto' className={SCROLL_AREA}>
            <div
              ref={historyRef}
              tabIndex={-1}
              // A payment picked from the history opens in these details. Picking the one already open closes the
              // history before its link navigates, so the page hosting these details stays.
              onClickCapture={(event) => {
                const picked = pickedTransaction(event);
                if (!picked) return;
                if (picked === transactionId) {
                  event.preventDefault();
                  setHistoryMerchantId(null);
                } else {
                  returnFocusRef.current = null;
                  returnScrollRef.current = null;
                  focusHeadingRef.current = true;
                }
              }}
              role='region'
              aria-label='Payment history'
              className='px-4 pt-6 pb-6 focus-visible:outline-none'
            >
              <MerchantPanel
                id={historyMerchantId}
                onBack={() => setHistoryMerchantId(null)}
                backLabel='Transaction'
                keepListView
                currentTransactionId={transactionId}
                onClose={onClose}
              />
            </div>
          </ScrollArea>
        )}
      </div>
    </CategoryDraftContext.Provider>
  );
}
