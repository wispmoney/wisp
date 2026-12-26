import type {RecurringSeries} from '@wisp/contracts';
import {Repeat} from 'lucide-react';
import {useEffect, useRef} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {DetailsRail} from '@/components/shared/details-rail';
import {Bone, TextBone, TileRowsSkeleton} from '@/components/shared/loading';
import {PanelCornerButton} from '@/components/shared/panel-corner-button';
import {PropertyHeader, PropertyList, PropertyRow} from '@/components/shared/property-list';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {TooltipProvider} from '@/components/ui/tooltip';
import {useHasRail} from '@/hooks/use-has-rail';

import {useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {usePanelContent} from '../hooks/use-panel-content';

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
        <DetailsRail label='Recurring payment' onClose={onClose} focusOnOpen>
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

function PanelBones() {
  return (
    <div role='status' aria-label='Loading recurring payment' aria-busy>
      <div aria-hidden className='@container grid grid-cols-1 gap-6'>
        <PropertyHeader
          kind={{icon: Repeat, label: 'Recurring payment'}}
          amount={<TextBone className='w-[5em]' />}
          tile={<Bone className='size-7 shrink-0 rounded-full' />}
          title={<TextBone className='w-[9em]' />}
          caption={<TextBone className='w-[10em]' />}
        />
        <PropertyList>
          {['w-[8em]', 'w-[5em]', 'w-[5em]', 'w-[8em]'].map((width, index) => (
            <PropertyRow key={index} label={<TextBone className='w-[5em]' />}>
              <span>
                <TextBone className={width} />
              </span>
            </PropertyRow>
          ))}
        </PropertyList>
        <ul className='-mx-3 mt-8'>
          <TileRowsSkeleton count={3} />
        </ul>
      </div>
    </div>
  );
}

function Panel({series, baseCurrency, asOf, onClose, pinClose, paymentId, onPayment}: PanelProps) {
  const {content, failure} = usePanelContent();
  const updating = useUpdateRecurringSeries();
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
        hidden={content !== undefined && paymentId !== null}
        className='min-h-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block'
      >
        <div
          ref={listRef}
          className='px-4 pt-6 pb-6 max-md:pb-[calc(--spacing(18)+var(--spacing-dock-band))]'
        >
          <section
            aria-label='Recurring payment details'
            aria-busy={updating.isPending || undefined}
            className='relative'
          >
            <PanelCornerButton
              action='close'
              place='inset'
              label='Close details'
              onClick={onClose}
            />
            {content && (
              <content.RecurringSeriesDetail
                series={series}
                baseCurrency={baseCurrency}
                asOf={asOf}
                updating={updating}
                onOpenPayment={openPayment}
              />
            )}
            {failure && (
              <FailedLoad title="Couldn't load this payment" failure={failure} className='pr-10' />
            )}
            {!content && !failure && <PanelBones />}
          </section>
        </div>
      </ScrollArea>
      {content && paymentId && (
        <content.BankTransactionDetailsPanel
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
