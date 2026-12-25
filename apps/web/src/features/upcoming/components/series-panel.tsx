import type {RecurringSeries} from '@wisp/contracts';
import {useEffect, useRef} from 'react';

import {DetailsRail} from '@/components/shared/details-rail';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {TooltipProvider} from '@/components/ui/tooltip';
import {BankTransactionDetailsPanel} from '@/features/banking/components/bank-transaction-details-panel';
import {useHasRail} from '@/hooks/use-has-rail';

import {RecurringSeriesDetail} from './recurring-series-detail';

type PanelProps = {
  series: RecurringSeries;
  baseCurrency: string | null;
  asOf: string;
  onClose: () => void;
  pinClose: boolean;
  paymentId: string | null;
  onPayment: (transactionId: string | null) => void;
};

export function SeriesPanel({
  shown,
  onClose,
  returnFocus,
  ...rest
}: {
  shown: {id: string; series: RecurringSeries} | null;
  returnFocus: () => void;
} & Omit<PanelProps, 'series' | 'pinClose'>) {
  const hasRail = useHasRail();
  const panel = shown && (
    <TooltipProvider delayDuration={300}>
      <Panel key={shown.id} series={shown.series} onClose={onClose} pinClose={hasRail} {...rest} />
    </TooltipProvider>
  );
  if (hasRail)
    return (
      panel && (
        <DetailsRail label='Recurring payment' takesRoom={false} onClose={onClose}>
          {panel}
        </DetailsRail>
      )
    );
  return (
    <ResponsiveDialog
      open={shown !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <ResponsiveDialogContent
        dismiss='own'
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
        ownScroll
        aria-label='Recurring payment'
        className='flex h-[min(90dvh,--spacing(224))] max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-h-[90vh] sm:max-w-xl'
      >
        <ResponsiveDialogTitle className='sr-only'>
          {shown?.series.name ?? 'Recurring payment'}
        </ResponsiveDialogTitle>
        {panel}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function Panel({series, baseCurrency, asOf, onClose, pinClose, paymentId, onPayment}: PanelProps) {
  const returnTo = useRef<{id: string; scrollTop: number} | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const viewport = () =>
    listRef.current?.closest<HTMLElement>('[data-radix-scroll-area-viewport]') ?? null;
  const openPayment = (id: string) => {
    returnTo.current = {id, scrollTop: viewport()?.scrollTop ?? 0};
    onPayment(id);
  };
  useEffect(() => {
    if (paymentId || !returnTo.current) return;
    // Safari: resets the scroll of a hidden element.
    const area = viewport();
    if (area) area.scrollTop = returnTo.current.scrollTop;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-transaction-id="${returnTo.current.id}"] a`)
      ?.focus({preventScroll: true});
    returnTo.current = null;
  }, [paymentId]);
  return (
    <>
      {/* Radix: ScrollArea wraps its content in a display:table div that grows to its widest row. */}
      <ScrollArea
        type='auto'
        hidden={paymentId !== null}
        className='min-h-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block'
      >
        <div
          ref={listRef}
          className='px-4 pt-6 pb-6 max-md:pb-[calc(--spacing(18)+var(--spacing-dock-band))]'
        >
          <RecurringSeriesDetail
            series={series}
            baseCurrency={baseCurrency}
            asOf={asOf}
            onClose={onClose}
            onOpenPayment={openPayment}
          />
        </div>
      </ScrollArea>
      {paymentId && (
        <BankTransactionDetailsPanel
          transactionId={paymentId}
          onClose={onClose}
          pinClose={pinClose}
          focusOnOpen
          back={{
            label: 'recurring payment',
            onBack: () => onPayment(null),
          }}
          onOpenTransaction={onPayment}
        />
      )}
    </>
  );
}
