import {useRouter} from '@tanstack/react-router';
import type {RecurringSeries} from '@wisp/contracts';
import {type ReactNode, type RefObject, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import {KeepsFolds} from '@/components/core/fold';
import {Layer} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import {useListedTransactions} from '@/features/banking/api/use-listed-transactions';
import {usePanelPayments} from '@/features/banking/api/use-panel-payments';
import {withoutIbans} from '@/utils/account-numbers';
import {scrollerOf} from '@/utils/scroller-of';

import {useGetRecurringPayments} from '../api/use-get-recurring-payments';
import {useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {usePanelContent} from '../hooks/use-panel-content';
import type {RecurringView} from '../types/recurring-search';
import {type PaymentPoint, chartTitle, paymentPoints} from '../utils/payment-points';
import {OpenedPayment} from './opened-payment';
import {
  type PanelBanks,
  type PressedPayment,
  RecurringSeriesDetail,
} from './recurring-series-detail';

type Shown = {id: string; series: RecurringSeries};
type Opener = () => HTMLElement | null;

type SeriesPanelProps = {
  shown: Shown | null;
  view: RecurringView | undefined;
  allRecurring: ReactNode;
  baseCurrency: string | null;
  asOf: string;
  awaited: PanelBanks;
  host: HTMLElement | null;
  onClose: () => void;
  onBack: () => void;
  seriesOpener: Opener;
  allOpener: Opener;
  returnFocus: () => void;
  paymentId: string | null;
  onPayment: (transactionId: string | null) => void;
};

const isFirstPage = ({state}: ReturnType<typeof useRouter>) => !state.resolvedLocation;

export function SeriesPanel({
  shown,
  view,
  allRecurring,
  host,
  onClose,
  onBack,
  seriesOpener,
  allOpener,
  returnFocus,
  paymentId,
  ...props
}: SeriesPanelProps) {
  const router = useRouter();
  const open = shown !== null || view !== undefined;
  const [last, setLast] = useState({
    shown,
    view,
    open,
    visit: 0,
    layer: 0,
    alreadyOpen: isFirstPage(router),
  });
  if (
    open !== last.open ||
    (open && (view !== last.view || shown?.series !== last.shown?.series))
  ) {
    const isSame = last.open && shown !== null && shown.id === last.shown?.id;
    const staysOpen = !open || (last.open && (view && last.view ? true : isSame));
    setLast({
      shown: open ? shown : last.shown,
      view: open ? view : last.view,
      open,
      visit: shown && !isSame ? last.visit + 1 : last.visit,
      layer: staysOpen ? last.layer : last.layer + 1,
      alreadyOpen: staysOpen ? last.alreadyOpen : last.open,
    });
  }
  const [reopenedLayer, setReopenedLayer] = useState<number>();
  if (paymentId && reopenedLayer !== last.layer) setReopenedLayer(last.layer);
  const [tableVisit, setTableVisit] = useState<number>();
  const isTable = last.shown !== null && tableVisit === last.visit;
  const {loaded} = useListedTransactions(
    useGetRecurringPayments(last.shown?.series.key ?? '', {enabled: false}),
  );
  const [folds, setFolds] = useState<{layer: number; open: readonly string[]}>();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const placeRef = useRef<ListPlace | null>(null);
  const latestPayment = useRef(paymentId);
  useEffect(() => {
    latestPayment.current = paymentId;
  }, [paymentId]);

  if (!last.shown && !last.view) return null;
  const opener = last.view ? allOpener : seriesOpener;
  const back = last.view && last.shown ? onBack : undefined;
  const title = last.shown ? 'Recurring payment' : 'All recurring';
  const points =
    last.shown?.series.amountKind === 'VARIABLE' ? paymentPoints(last.shown.series, loaded) : [];
  const tableTitle = isTable ? chartTitle(points.length) : undefined;
  return (
    <>
      {paymentId === null && (
        <Layer
          key={`layer ${last.layer}`}
          open={last.open}
          alreadyOpen={last.alreadyOpen || reopenedLayer === last.layer}
          title={tableTitle ?? title}
          panel={host}
          tall={last.view !== undefined}
          opener={opener}
          returnTo={() => (latestPayment.current === null ? opener() : false)}
          onClose={onClose}
          onBack={tableTitle ? () => setTableVisit(undefined) : back}
        >
          <StepMovement
            step={last.shown ? `payment ${last.visit}` : 'all'}
            place={last.shown ? 1 : 0}
          >
            {last.shown ? (
              <div ref={setSlot} />
            ) : (
              <KeepsPlace placeRef={placeRef} layer={last.layer}>
                <KeepsFolds
                  open={folds?.layer === last.layer ? folds.open : NONE_OPEN}
                  onChange={(open) => setFolds({layer: last.layer, open})}
                >
                  {allRecurring}
                </KeepsFolds>
              </KeepsPlace>
            )}
          </StepMovement>
        </Layer>
      )}
      {last.shown && (
        <Session
          key={`visit ${last.visit}`}
          {...props}
          series={last.shown.series}
          open={last.open}
          slot={slot}
          onClose={onClose}
          isTable={isTable}
          points={points}
          onTable={() => setTableVisit(last.visit)}
          returnFocus={last.view ? () => allOpener()?.focus({preventScroll: true}) : returnFocus}
          paymentId={paymentId}
        />
      )}
    </>
  );
}

const NONE_OPEN: readonly string[] = [];

type ListPlace = {layer: number; top: number};

function KeepsPlace({
  placeRef,
  layer,
  children,
}: {
  placeRef: RefObject<ListPlace | null>;
  layer: number;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = scrollerOf(root.current!);
    const place = placeRef.current;
    if (scroller && place?.layer === layer) scroller.scrollTop = place.top;
  }, [placeRef, layer]);
  const keep = () => {
    placeRef.current = {layer, top: scrollerOf(root.current!)?.scrollTop ?? 0};
  };
  return (
    <div ref={root} onClickCapture={keep}>
      {children}
    </div>
  );
}

function Session({
  series,
  open,
  slot,
  baseCurrency,
  asOf,
  awaited,
  onClose,
  isTable,
  points,
  onTable,
  returnFocus,
  paymentId,
  onPayment,
}: Pick<
  SeriesPanelProps,
  'baseCurrency' | 'asOf' | 'awaited' | 'onClose' | 'returnFocus' | 'paymentId' | 'onPayment'
> & {
  series: RecurringSeries;
  open: boolean;
  slot: HTMLElement | null;
  isTable: boolean;
  points: PaymentPoint[];
  onTable: () => void;
}) {
  const [opened] = useState(series);
  const [firstAwaited, setFirstAwaited] = useState(awaited);
  const isFirstOpen = firstAwaited.isLoading || firstAwaited.isReading;
  if (isFirstOpen && awaited !== firstAwaited) setFirstAwaited(awaited);
  const loading = usePanelContent(open);
  const payments = usePanelPayments(useGetRecurringPayments(series.key));

  const isOpen = useRef(open);
  useEffect(() => {
    isOpen.current = open;
    return () => {
      isOpen.current = false;
    };
  }, [open]);
  const updates = useUpdateRecurringSeries(series);
  const {trackShown} = updates;
  const isShown = open && paymentId === null;
  useEffect(() => trackShown(isShown), [trackShown, isShown]);
  const pressedRef = useRef<PressedPayment | null>(null);

  const Table = loading.content?.PaymentTable;
  return (
    <>
      {slot &&
        createPortal(
          <StepMovement step={isTable ? 'table' : 'details'} place={isTable ? 1 : 0}>
            {isTable && Table ? (
              <Table series={series} points={points} />
            ) : (
              <RecurringSeriesDetail
                pressedRef={pressedRef}
                series={series}
                opened={opened}
                baseCurrency={baseCurrency}
                asOf={asOf}
                awaited={firstAwaited}
                payments={payments}
                points={points}
                updates={updates}
                chart={{Chart: loading.content?.PaymentChart, failure: loading.failure}}
                onTable={onTable}
                onOpenPayment={onPayment}
              />
            )}
          </StepMovement>,
          slot,
        )}
      {(paymentId !== null || !open) && (
        <OpenedPayment
          id={paymentId}
          name={withoutIbans(series.name)}
          loading={loading}
          onClose={onClose}
          onOpen={onPayment}
          returnFocus={() => {
            if (!isOpen.current) returnFocus();
          }}
        />
      )}
    </>
  );
}
