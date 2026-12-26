import {useRouter} from '@tanstack/react-router';
import type {RecurringSeries} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import {useListedTransactions} from '@/features/banking/api/use-listed-transactions';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {useGetRecurringPayments} from '../api/use-get-recurring-payments';
import {useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {usePanelContent} from '../hooks/use-panel-content';
import {chartTitle, paymentPoints} from '../utils/payment-points';
import {OpenedPayment} from './opened-payment';
import {
  type PanelBanks,
  type PressedPayment,
  RecurringSeriesDetail,
} from './recurring-series-detail';

type Shown = {id: string; series: RecurringSeries};

type SeriesPanelProps = {
  shown: Shown | null;
  baseCurrency: string | null;
  asOf: string;
  awaited: PanelBanks;
  host: HTMLElement | null;
  onClose: () => void;
  opener: () => HTMLElement | null;
  returnFocus: () => void;
  paymentId: string | null;
  onPayment: (transactionId: string | null) => void;
};

const isFirstPage = ({state}: ReturnType<typeof useRouter>) => !state.resolvedLocation;

export function SeriesPanel({shown, ...props}: SeriesPanelProps) {
  const router = useRouter();
  const [last, setLast] = useState({
    shown,
    open: shown !== null,
    visit: 0,
    alreadyOpen: isFirstPage(router),
  });
  const open = shown !== null;
  if (open !== last.open || (shown && shown.series !== last.shown?.series)) {
    const isSame = open && last.open && shown.id === last.shown?.id;
    setLast({
      shown: shown ?? last.shown,
      open,
      visit: open && !isSame ? last.visit + 1 : last.visit,
      alreadyOpen: isSame ? last.alreadyOpen : last.open,
    });
  }
  if (!last.shown) return null;
  return (
    <Session
      key={last.visit}
      {...props}
      series={last.shown.series}
      open={last.open}
      alreadyOpen={last.alreadyOpen}
    />
  );
}

function Session({
  series,
  open,
  alreadyOpen,
  baseCurrency,
  asOf,
  awaited,
  host,
  onClose,
  opener,
  returnFocus,
  paymentId,
  onPayment,
}: Omit<SeriesPanelProps, 'shown'> & {
  series: RecurringSeries;
  open: boolean;
  alreadyOpen: boolean;
}) {
  const [opened] = useState(series);
  const [firstAwaited, setFirstAwaited] = useState(awaited);
  if (firstAwaited.isLoading && awaited !== firstAwaited) setFirstAwaited(awaited);
  const loading = usePanelContent(open);
  const query = useGetRecurringPayments(series.key);
  const payments = {...useListedTransactions(query), query, failure: useHeldFailure(query)};
  const points = series.amountKind === 'VARIABLE' ? paymentPoints(series, payments.loaded) : [];
  const [step, setStep] = useState<'details' | 'table'>('details');
  const [wasPaymentOpen, setWasPaymentOpen] = useState(false);
  if (paymentId && !wasPaymentOpen) setWasPaymentOpen(true);

  const latest = useRef({open, paymentId});
  useEffect(() => {
    latest.current = {open, paymentId};
    return () => {
      latest.current = {...latest.current, open: false};
    };
  }, [open, paymentId]);
  const updates = useUpdateRecurringSeries(series);
  const {trackShown} = updates;
  const isShown = open && paymentId === null;
  useEffect(() => trackShown(isShown), [trackShown, isShown]);
  const pressedRef = useRef<PressedPayment | null>(null);

  const Table = loading.content?.PaymentTable;
  return (
    <>
      {paymentId === null && (
        <Layer
          open={open}
          alreadyOpen={alreadyOpen || wasPaymentOpen}
          title={step === 'table' ? chartTitle(points.length) : 'Recurring payment'}
          panel={host}
          opener={opener}
          returnTo={() => (latest.current.paymentId === null ? opener() : false)}
          onClose={onClose}
          onBack={step === 'table' ? () => setStep('details') : undefined}
        >
          <StepMovement step={step} place={step === 'table' ? 1 : 0}>
            {step === 'table' && Table ? (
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
                onTable={() => setStep('table')}
                onOpenPayment={onPayment}
              />
            )}
          </StepMovement>
        </Layer>
      )}
      {(paymentId !== null || !open) && (
        <OpenedPayment
          id={paymentId}
          name={series.name}
          loading={loading}
          onClose={onClose}
          onOpen={onPayment}
          returnFocus={() => {
            if (!latest.current.open) returnFocus();
          }}
        />
      )}
    </>
  );
}
