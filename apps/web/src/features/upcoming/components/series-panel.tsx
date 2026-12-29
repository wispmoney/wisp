import {useRouter} from '@tanstack/react-router';
import type {RecurringSeries} from '@wisp/contracts';
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';

import {KeepsFolds} from '@/components/core/fold';
import {StepMovement} from '@/components/core/step-movement';
import {useListedTransactions} from '@/features/banking/api/use-listed-transactions';
import {usePanelPayments} from '@/features/banking/api/use-panel-payments';
import {recurringName} from '@/features/banking/utils/recurring-format';
import {scrollerOf} from '@/utils/scroller-of';

import {useGetRecurringPayments} from '../api/use-get-recurring-payments';
import {useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {usePanelContent} from '../hooks/use-panel-content';
import type {RecurringView} from '../types/recurring-search';
import {type PaymentPoint, chartTitle, paymentPoints} from '../utils/payment-points';
import {OpenedPayment, PanelLayer} from './opened-payment';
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
  paymentId,
  onPayment,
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
  const [payment, setPayment] = useState({id: paymentId, visit: 0});
  if (open && paymentId !== payment.id) setPayment({id: paymentId, visit: payment.visit + 1});
  const [tableVisit, setTableVisit] = useState<number>();
  const isTable = last.shown !== null && tableVisit === last.visit;
  const {loaded} = useListedTransactions(
    useGetRecurringPayments(last.shown?.series.key ?? '', {enabled: false}),
  );
  const [folds, setFolds] = useState<{layer: number; open: readonly string[]}>();
  const [slot, setSlot] = useState<Slot | null>(null);
  const placeRef = useRef<ListPlace | null>(null);
  const headerRef = useRef<ComponentProps<typeof PanelLayer>['headerRef']['current']>(null);

  if (!last.shown && !last.view) return null;
  const opener = last.view ? allOpener : seriesOpener;
  const back = last.view && last.shown ? onBack : undefined;
  const title = last.shown ? recurringName(last.shown.series.direction) : 'All recurring';
  const points =
    last.shown?.series.amountKind === 'VARIABLE' ? paymentPoints(last.shown.series, loaded) : [];
  const tableTitle = isTable ? chartTitle(points.length) : undefined;
  const step = stepOf(last, payment);
  const leaveTable = tableTitle ? () => setTableVisit(undefined) : undefined;
  const goBack = payment.id ? () => onPayment(null) : (leaveTable ?? back);
  return (
    <>
      <PanelLayer
        key={`layer ${last.layer}`}
        headerRef={headerRef}
        open={last.open}
        alreadyOpen={last.alreadyOpen}
        title={payment.id ? 'Transaction' : (tableTitle ?? title)}
        stepId={payment.id ? step.name : undefined}
        panel={host}
        fillsPhone
        opener={opener}
        onClose={onClose}
        onBack={goBack}
      >
        <StepMovement step={step.name} place={step.place}>
          {last.shown ? (
            <SlotFor key={step.name} step={step.name} onSlot={setSlot} />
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
      </PanelLayer>
      {last.shown && (
        <Session
          key={`visit ${last.visit}`}
          {...props}
          series={last.shown.series}
          open={last.open}
          slot={slot?.step === step.name ? slot.element : null}
          isTable={isTable}
          points={points}
          onTable={() => setTableVisit(last.visit)}
          payment={payment.id ? {id: payment.id, visit: payment.visit} : null}
          onPayment={onPayment}
          headerRef={headerRef}
        />
      )}
    </>
  );
}

type Slot = {step: string; element: HTMLElement};

function SlotFor({step, onSlot}: {step: string; onSlot: (slot: Slot | null) => void}) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    onSlot({step, element: root.current!});
    return () => onSlot(null);
  }, [step, onSlot]);
  return <div ref={root} />;
}

function stepOf(
  {shown, visit}: {shown: Shown | null; visit: number},
  payment: {id: string | null; visit: number},
) {
  if (!shown) return {name: 'all', place: 0};
  if (payment.id) return {name: `transaction ${payment.visit}`, place: 2};
  return {name: `payment ${visit}`, place: 1};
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
  isTable,
  points,
  onTable,
  payment,
  onPayment,
  headerRef,
}: Pick<SeriesPanelProps, 'baseCurrency' | 'asOf' | 'awaited' | 'onPayment'> & {
  series: RecurringSeries;
  open: boolean;
  slot: HTMLElement | null;
  isTable: boolean;
  points: PaymentPoint[];
  onTable: () => void;
  payment: {id: string; visit: number} | null;
  headerRef: ComponentProps<typeof PanelLayer>['headerRef'];
}) {
  const [opened] = useState(series);
  const [firstAwaited, setFirstAwaited] = useState(awaited);
  const isFirstOpen = firstAwaited.isLoading || firstAwaited.isReading;
  if (isFirstOpen && awaited !== firstAwaited) setFirstAwaited(awaited);
  const loading = usePanelContent(open);
  const payments = usePanelPayments(useGetRecurringPayments(series.key));
  const updates = useUpdateRecurringSeries(series);
  const {trackShown} = updates;
  const isShown = open && payment === null;
  useEffect(() => trackShown(isShown), [trackShown, isShown]);
  const pressedRef = useRef<PressedPayment | null>(null);

  const Table = loading.content?.PaymentTable;
  if (!slot) return null;
  if (payment)
    return (
      <OpenedPayment
        key={payment.visit}
        id={payment.id}
        open={open}
        slot={slot}
        series={series}
        loading={loading}
        headerRef={headerRef}
        onBack={() => onPayment(null)}
        onOpen={onPayment}
      />
    );
  return createPortal(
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
  );
}
