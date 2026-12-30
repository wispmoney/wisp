import type {RecurringSeries} from '@wisp/contracts';
import {type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import type {LayerProps} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import {FIRST_PANEL_ROWS, usePanelPayments} from '@/features/banking/api/use-panel-payments';
import {recurringName} from '@/features/banking/utils/recurring-format';

import {useGetRecurringPayments} from '../api/use-get-recurring-payments';
import {type FailedChanges, useUpdateRecurringSeries} from '../api/use-update-recurring-series';
import {useOpenSeries} from '../hooks/use-open-series';
import {usePanelContent} from '../hooks/use-panel-content';
import {useRecurringLists} from '../hooks/use-recurring-lists';
import {chartTitle, paymentPoints} from '../utils/payment-points';
import {
  type PressedPayment,
  RecurringBones,
  RecurringSeriesDetail,
} from './recurring-series-detail';

export type RecurringPlace = {
  listed: number;
  isTable: boolean;
  pressed: PressedPayment | null;
};

declare module '@/hooks/use-shown-entry' {
  interface LeftDetails {
    recurring?: RecurringPlace;
  }
}

let lastShown: {key: string; failed: FailedChanges} | undefined;

type RecurringLayer = Pick<LayerProps, 'title' | 'onBack' | 'children'>;

type RecurringStepsProps = {
  asked: string;
  open: boolean;
  returned: RecurringPlace | undefined;
  placeRef: RefObject<RecurringPlace | undefined>;
  onMoved: (key: string) => void;
  onGone: () => void;
  onOpenTransaction: (id: string) => void;
  children: (layer: RecurringLayer) => ReactNode;
};

export function RecurringSteps({asked, open, onMoved, onGone, ...session}: RecurringStepsProps) {
  const {all, isSettled, lists, failure, awaited, today} = useRecurringLists();
  const opened = useOpenSeries({
    all,
    settled: isSettled && open,
    asked,
    onMoved: (key) => (key ? onMoved(key) : onGone()),
  });
  if (!opened)
    return session.children({
      title: recurringName('EXPENSE'),
      children: failure ? (
        <FailedLoad
          size='page'
          titleAs='h3'
          title="Couldn't load your bills and income"
          failure={failure}
        />
      ) : (
        <RecurringBones />
      ),
    });
  return (
    <Session
      key={opened.id}
      {...session}
      open={open}
      series={opened.series}
      baseCurrency={lists?.expenses.baseCurrency ?? null}
      asOf={today}
      awaited={awaited}
    />
  );
}

function Session({
  series,
  open,
  baseCurrency,
  asOf,
  awaited,
  returned,
  placeRef,
  onOpenTransaction,
  children,
}: Pick<
  RecurringStepsProps,
  'open' | 'returned' | 'placeRef' | 'onOpenTransaction' | 'children'
> & {
  series: RecurringSeries;
  baseCurrency: string | null;
  asOf: string;
  awaited: ReturnType<typeof useRecurringLists>['awaited'];
}) {
  const [isTable, setTable] = useState(returned?.isTable ?? false);
  const [opened] = useState(series);
  const [firstAwaited, setFirstAwaited] = useState(awaited);
  const isFirstOpen = firstAwaited.isLoading || firstAwaited.isReading;
  if (isFirstOpen && awaited !== firstAwaited) setFirstAwaited(awaited);
  const loading = usePanelContent(open);
  const payments = usePanelPayments(useGetRecurringPayments(series.key), returned?.listed);
  const updates = useUpdateRecurringSeries(
    series,
    returned && lastShown?.key === series.key ? lastShown.failed : undefined,
  );
  const {trackShown, failures} = updates;
  const hidden = failures.hidden.inPlace.text;
  const linked = failures.linked.inPlace.text;
  const cancelled = failures.cancelled.inPlace.text;
  useEffect(() => {
    lastShown = {key: series.key, failed: {hidden, linked, cancelled}};
  }, [series.key, hidden, linked, cancelled]);
  useEffect(() => trackShown(open), [trackShown, open]);
  const pressedRef = useRef<PressedPayment | null>(returned?.pressed ?? null);
  const points = series.amountKind === 'VARIABLE' ? paymentPoints(series, payments.loaded) : [];
  const listed = Math.max(FIRST_PANEL_ROWS, payments.listed.length);
  useLayoutEffect(() => {
    placeRef.current = {listed, isTable, pressed: null};
  }, [placeRef, listed, isTable]);

  const Table = loading.content?.PaymentTable;
  return children({
    title: isTable ? chartTitle(points.length) : recurringName(series.direction),
    onBack: isTable ? () => setTable(false) : undefined,
    children: (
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
            onTable={() => setTable(true)}
            onOpenPayment={(id) => {
              placeRef.current = {
                listed,
                isTable,
                pressed: pressedRef.current,
              };
              onOpenTransaction(id);
            }}
          />
        )}
      </StepMovement>
    ),
  });
}
