import type {BankTransactionTotals} from '@wisp/contracts';

import {FailedLoad} from '@/components/core/failed-load';
import {Figure} from '@/components/core/figure';
import {WordBone} from '@/components/core/line-bone';
import {Row, RowLine} from '@/components/core/row';
import {SectionHeading} from '@/components/core/section-heading';
import {useIsOutline} from '@/components/shared/use-outline';
import {MissingAmounts} from '@/features/banking/components/missing-amounts';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import type {Failure} from '@/hooks/use-held-failure';
import {toCents} from '@/utils/cents';
import {DOT} from '@/utils/dotted';
import {longestOf} from '@/utils/figure-text';
import {netAmount} from '@/utils/format-currency';
import {formatMoney} from '@/utils/money';

import {missingAmountsOf, summaryFigure, transactionCount} from '../utils/lines';

export const TOTALS_FAILED = "Couldn't load the totals";

type Totals = Pick<
  BankTransactionTotals,
  'spending' | 'income' | 'net' | 'count' | 'baseCurrency' | 'excluded'
>;

export function MetaSummary({
  totals,
  cashFlows,
  recalculating,
}: {
  recalculating: boolean;
  totals: Totals;
  cashFlows: BankTransactionFilterParams['cashFlows'];
}) {
  const currency = totals.baseCurrency;
  const money = !recalculating && currency && summaryFigure(totals, currency, cashFlows);
  return (
    <span
      data-testid='bank-transactions-summary-strip'
      className='flex min-w-0 flex-wrap py-2 whitespace-pre @min-summary:flex-nowrap'
    >
      <span className='h-summary @max-summary:basis-full'>{transactionCount(totals.count)}</span>
      {recalculating && (
        <span data-sweeps>
          <span className='@max-summary:hidden'>{' · '}</span>
          <WordBone words='Spending €1,000.00' />
        </span>
      )}
      {money && (
        <>
          <span className='@max-summary:hidden'>{' · '}</span>
          <b className='flex h-summary min-w-0 grow basis-full font-semibold text-ink @min-summary:basis-0'>
            {`${money.label} `}
            <span className='@container min-w-0 flex-1'>
              <Figure size='meta' longest={money}>
                {money.text}
              </Figure>
            </span>
          </b>
        </>
      )}
    </span>
  );
}

const FLOWS = [
  {cashFlow: 'SPENDING', label: 'Spending'},
  {cashFlow: 'INCOME', label: 'Income'},
] as const;

export function ViewTotals({
  totals,
  settling,
  filters,
  onFlow,
  recalculating = false,
  loading = false,
  inactive = false,
  failure,
}: {
  failure?: Failure;
  recalculating?: boolean;
  loading?: boolean;
  totals: Totals | undefined;
  settling: boolean;
  filters: BankTransactionFilterParams;
  onFlow: (cashFlow: 'SPENDING' | 'INCOME') => void;
  inactive?: boolean;
}) {
  const waits = useIsOutline() || recalculating || loading;
  const currency = waits ? null : (totals?.baseCurrency ?? null);
  const money = (value: string) => (currency ? formatMoney(value, currency) : '—');
  const figures = totals && {
    SPENDING: money(totals.spending),
    INCOME: money(totals.income),
    net: currency ? netAmount(Number(totals.net), currency) : '—',
  };
  const longest = longestOf(Object.values(figures ?? {}).map((text) => ({text})));
  const figure = (key: 'SPENDING' | 'INCOME' | 'net') => (
    <Figure size='amount' longest={longest}>
      {waits ? <WordBone words='€1,000.00' /> : figures?.[key]}
    </Figure>
  );
  return (
    <section
      aria-labelledby='view-totals-heading'
      inert={inactive || undefined}
      data-sweeps={recalculating || loading || undefined}
      className='flex flex-col'
    >
      <SectionHeading id='view-totals-heading' title='In this view' />
      {failure ? (
        <FailedLoad title={TOTALS_FAILED} failure={failure} />
      ) : (
        <ul className='@container flex flex-col'>
          {FLOWS.map(({cashFlow, label}) => (
            <li key={cashFlow}>
              <Row
                onClick={() => onFlow(cashFlow)}
                title={label}
                value={figure(cashFlow)}
                incoming={
                  !waits &&
                  cashFlow === 'INCOME' &&
                  totals !== undefined &&
                  toCents(totals.income) > 0
                }
              />
            </li>
          ))}
          <li>
            <RowLine title='Left over' value={figure('net')} />
          </li>
        </ul>
      )}
      {totals && (
        <p className='pt-2 font-text text-meta text-ink-quiet'>
          {transactionCount(totals.count)}
          {currency &&
            !settling &&
            filters.baseAmount !== 'MISSING' &&
            totals.excluded.missingBaseAmount > 0 && (
              <>
                {DOT}
                <MissingAmounts {...missingAmountsOf(totals)} />
              </>
            )}
        </p>
      )}
    </section>
  );
}
