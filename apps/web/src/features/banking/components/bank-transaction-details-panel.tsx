import {BANK_TRANSACTION_ERROR_COPY, BankTransaction} from '@wisp/contracts';
import {ArrowLeftRight, FileQuestion} from 'lucide-react';
import {type MouseEvent, type ReactNode, type Ref, useEffect, useRef, useState} from 'react';

import {PERIODS} from '@/components/charts/period-bar';
import {LayerHeader} from '@/components/core/layer';
import {ScrollArea as CoreScrollArea} from '@/components/core/scroll-area';
import {useStepFocus} from '@/components/core/use-step-focus';
import {CurrencyAmount} from '@/components/shared/currency-amount';
import {Bone, TextBone} from '@/components/shared/loading';
import {PanelCornerButton} from '@/components/shared/panel-corner-button';
import {PropertyHeader, PropertyTitle} from '@/components/shared/property-list';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {ScrollArea} from '@/components/ui/scroll-area';
import {MerchantDetails} from '@/features/merchants/components/merchant-details';
import {BankTransactionCategoryImpactStep} from '@/features/transactions/components/bank-transaction-category-impact';
import {useIsOnline} from '@/hooks/use-connection';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useLayerStep} from '@/hooks/use-layer-step';
import {errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';
import {opensNewTab} from '@/utils/opens-new-tab';

import {useGetBankTransaction} from '../api/use-get-bank-transaction';
import {resolveBankTransactionDisplayTitle} from '../utils/formatters';
import {type CategoryDraft, CategoryDraftContext} from './bank-transaction-category-draft';
import {BankTransactionDetails, BankTransactionDetailsSkeleton} from './bank-transaction-details';
import {PaymentMark} from './merchant-mark';

const SCROLL_AREA =
  'grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:min-h-0 [&>[data-radix-scroll-area-viewport]]:overscroll-contain';

type BankTransactionDetailsPanelProps = {
  transactionId: BankTransaction['id'];
  onClose: () => void;
  renderTitle?: (title: ReactNode) => ReactNode;
  focusOnOpen?: boolean;
  pinClose?: boolean;
  onPaper?: boolean;
  back?: {label: string; onBack: () => void};
  onOpenTransaction?: (id: BankTransaction['id']) => void;
};

function pickedTransaction(event: MouseEvent<HTMLElement>) {
  if (opensNewTab(event)) return null;
  const link = event.target instanceof Element && event.target.closest('a');
  return link ? new URL(link.href).searchParams.get('transactionId') : null;
}

export function BankTransactionDetailsPanel({
  transactionId,
  onClose,
  renderTitle = (title) => title,
  focusOnOpen = false,
  pinClose = true,
  onPaper = false,
  back,
  onOpenTransaction,
}: BankTransactionDetailsPanelProps) {
  const isOnline = useIsOnline();
  const {transaction, isPending, isFetching, isError, error, refetch} = useGetBankTransaction(
    transactionId,
    true,
  );
  const accountId = useCurrentAccountId();
  const [draft, setDraft] = useState<CategoryDraft | null>(null);
  const [historyMerchantId, setHistoryMerchantId] = useState<string | null>(null);
  const [table, setTable] = useState<keyof typeof PERIODS>();
  const showTransaction = () => {
    setTable(undefined);
    setHistoryMerchantId(null);
  };
  const [shown, setShown] = useState({transactionId, accountId});
  if (shown.transactionId !== transactionId || shown.accountId !== accountId) {
    setShown({transactionId, accountId});
    setDraft(null);
    showTransaction();
  }
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnOpen) headingRef.current?.focus({preventScroll: true});
  }, [focusOnOpen, transactionId]);
  const historyRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // Safari: resets the scroll of a hidden element.
  const returnScrollRef = useRef<{viewport: Element; top: number} | null>(null);
  const focusHeadingRef = useRef(false);
  const isCorrecting = draft !== null && transaction !== undefined;
  useEffect(() => {
    if (isCorrecting) return;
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
  }, [isCorrecting, historyMerchantId, transactionId]);
  const returnTo = (from: HTMLElement | null) => {
    returnFocusRef.current = from;
    const viewport = from?.closest('[data-radix-scroll-area-viewport]');
    returnScrollRef.current = viewport ? {viewport, top: viewport.scrollTop} : null;
  };
  const openHistory = (merchantGroupId: string, from: HTMLElement) => {
    returnTo(from);
    setHistoryMerchantId(merchantGroupId);
  };
  const openFromMerchant = (picked: string, event: MouseEvent) => {
    if (!onOpenTransaction || opensNewTab(event)) return;
    event.preventDefault();
    if (picked === transactionId) return showTransaction();
    returnFocusRef.current = null;
    returnScrollRef.current = null;
    focusHeadingRef.current = true;
    onOpenTransaction(picked);
  };
  const startDraft = (next: CategoryDraft, from: HTMLElement | null) => {
    returnTo(from);
    showTransaction();
    setDraft(next);
  };

  const refusal = errorCode(error, ['transaction_not_found']);
  const isLoading = isPending || (isFetching && !transaction);
  const title = transaction
    ? resolveBankTransactionDisplayTitle(transaction)
    : 'Transaction details';
  const internal = transaction?.cashFlowTreatment === 'INTERNAL';
  const incoming = transaction?.direction === 'INCOME';
  const headerAmount = () => {
    if (transaction)
      return <CurrencyAmount amount={Number(transaction.amount)} currency={transaction.currency} />;
    return isLoading ? <TextBone className='w-[4.5em]' /> : undefined;
  };
  const longAmount =
    transaction !== undefined &&
    formatCurrency(Number(transaction.amount), transaction.currency).length > 12;

  const inStep = isCorrecting || historyMerchantId !== null;
  const pinnedPlace = onPaper ? 'beside' : 'pinned';
  const place = pinClose ? pinnedPlace : 'sheet';
  const closeButton = (
    <PanelCornerButton
      action='close'
      place={place}
      label='Close transaction details'
      onClick={onClose}
    />
  );
  const backButton = back && (
    <PanelCornerButton
      action='back'
      place={place}
      label={`Back to ${back.label}`}
      onClick={back.onBack}
    />
  );
  const detailsBody = () => {
    if (isLoading) return <BankTransactionDetailsSkeleton />;
    if (!transaction || (isError && isOnline)) {
      if (refusal)
        return (
          <StateMessage
            size='section'
            icon={FileQuestion}
            title={BANK_TRANSACTION_ERROR_COPY[refusal].title}
            description={BANK_TRANSACTION_ERROR_COPY[refusal].description}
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
          if (historyMerchantId || !onOpenTransaction || !picked || picked === transactionId)
            return;
          event.preventDefault();
          onOpenTransaction(picked);
        }}
      >
        {pinClose && !inStep && closeButton}
        {pinClose && !inStep && backButton}
        <ScrollArea
          key={transactionId}
          type='auto'
          hidden={inStep}
          className={SCROLL_AREA}
          aria-busy={isPending || isFetching}
        >
          <div className='@container relative grid gap-5 px-4 pt-6 pb-6'>
            {!pinClose && closeButton}
            {!pinClose && backButton}
            <PropertyHeader
              kind={{icon: ArrowLeftRight, label: 'Transaction'}}
              underBack={Boolean(back)}
              amount={headerAmount()}
              amountTestId='bank-transaction-detail-amount'
              longAmount={longAmount}
              amountClassName={cn(
                '[&>span]:whitespace-normal',
                incoming && !internal && 'text-success',
              )}
              tile={
                transaction ? (
                  <PaymentMark transaction={transaction} size='effect' />
                ) : (
                  isLoading && <Bone className='size-7 shrink-0 rounded-full' />
                )
              }
              title={renderTitle(
                <PropertyTitle
                  ref={headingRef}
                  tabIndex={-1}
                  className='focus-visible:outline-none'
                >
                  {isLoading ? (
                    <>
                      <TextBone className='w-[10em]' />
                      <span className='sr-only'>{title}</span>
                    </>
                  ) : (
                    title
                  )}
                </PropertyTitle>,
              )}
            />
            {detailsBody()}
          </div>
        </ScrollArea>
        {isCorrecting && (
          <BankTransactionCategoryImpactStep
            transaction={transaction}
            draft={draft}
            onSaved={() => setDraft(null)}
            onCancel={() => setDraft(null)}
          />
        )}
        {historyMerchantId && (
          <MerchantStep
            ref={historyRef}
            title={table ? PERIODS[table].title : 'Merchant'}
            onBack={table ? () => setTable(undefined) : showTransaction}
            onClose={onClose}
          >
            <MerchantDetails
              key={historyMerchantId}
              id={historyMerchantId}
              isTable={table !== undefined}
              onTable={setTable}
              currentTransactionId={transactionId}
              onPressTransaction={openFromMerchant}
            />
          </MerchantStep>
        )}
      </div>
    </CategoryDraftContext.Provider>
  );
}

function MerchantStep({
  ref,
  title,
  onBack,
  onClose,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  title: string;
  onBack: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  useLayerStep(onBack);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  useStepFocus(true, title, titleRef, body);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role='region'
      aria-label='Merchant'
      className='flex min-h-0 flex-1 flex-col px-4 pt-3 outline-none'
    >
      <LayerHeader
        presentation='panel'
        ground='card'
        title={title}
        titleRef={titleRef}
        onBack={onBack}
        onClose={onClose}
      />
      <CoreScrollArea
        label='Merchant'
        className='-mx-3 under-lid min-h-0 flex-1'
        viewportClassName='px-3 pb-6 lid-room'
      >
        <div ref={setBody}>{children}</div>
      </CoreScrollArea>
    </div>
  );
}
