import type {BankTransactionTotals} from '@wisp/contracts';

import {InlineLink} from '@/components/core/button';
import {Figure} from '@/components/core/figure';
import {Row, RowLine} from '@/components/core/row';
import {SectionHeading} from '@/components/core/section-heading';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {missingAmountsLabel} from '@/utils/currency-names';
import {longestOf} from '@/utils/figure-text';
import {signedAmount} from '@/utils/format-currency';
import {formatMoney, toCents} from '@/utils/money';

import {countLabel, summaryFigure} from '../utils/lines';

type Totals = Pick<
  BankTransactionTotals,
  'spending' | 'income' | 'net' | 'count' | 'baseCurrency' | 'excluded'
>;

export function MissingAmounts({totals}: {totals: Totals}) {
  const missing = totals.excluded.missingBaseAmount;
  if (!totals.baseCurrency || missing === 0) return null;
  return (
    <InlineLink
      look='note'
      to='/transactions'
      search={(prev) => ({...prev, baseAmount: 'MISSING' as const})}
      data-testid='missing-base-amounts-link'
    >
      {missingAmountsLabel(missing, totals.baseCurrency)}
    </InlineLink>
  );
}

export function MetaSummary({
  totals,
  cashFlows,
}: {
  totals: Totals;
  cashFlows: BankTransactionFilterParams['cashFlows'];
}) {
  const currency = totals.baseCurrency;
  const money = currency && summaryFigure(totals, currency, cashFlows);
  return (
    <span
      data-testid='bank-transactions-summary-strip'
      className='flex min-w-0 flex-wrap py-2 whitespace-pre @min-summary:flex-nowrap'
    >
      <span className='h-summary @max-summary:basis-full'>{countLabel(totals.count)}</span>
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
  inactive = false,
}: {
  totals: Totals | undefined;
  settling: boolean;
  filters: BankTransactionFilterParams;
  onFlow: (cashFlow: 'SPENDING' | 'INCOME') => void;
  inactive?: boolean;
}) {
  const currency = totals?.baseCurrency ?? null;
  const money = (value: string) => (currency ? formatMoney(value, currency) : '');
  const figures = totals && {
    SPENDING: money(totals.spending),
    INCOME: money(totals.income),
    net: currency ? signedAmount(Number(totals.net), currency) : '',
  };
  const longest = longestOf(Object.values(figures ?? {}).map((text) => ({text})));
  const figure = (key: 'SPENDING' | 'INCOME' | 'net') => (
    <Figure size='amount' longest={longest}>
      {figures?.[key]}
    </Figure>
  );
  return (
    <section
      aria-labelledby='view-totals-heading'
      inert={inactive || undefined}
      className='flex flex-col'
    >
      <SectionHeading id='view-totals-heading' title='In this view' />
      <ul className='@container flex flex-col'>
        {FLOWS.map(({cashFlow, label}) => (
          <li key={cashFlow}>
            <Row
              onClick={() => onFlow(cashFlow)}
              title={label}
              value={figure(cashFlow)}
              incoming={cashFlow === 'INCOME' && totals !== undefined && toCents(totals.income) > 0}
            />
          </li>
        ))}
        <li>
          <RowLine title='Left over' value={figure('net')} />
        </li>
      </ul>
      {totals && (
        <p className='pt-2 font-text text-meta text-ink-quiet'>
          {countLabel(totals.count)}
          {!settling &&
            filters.baseAmount !== 'MISSING' &&
            totals.excluded.missingBaseAmount > 0 && (
              <>
                {' · '}
                <MissingAmounts totals={totals} />
              </>
            )}
        </p>
      )}
    </section>
  );
}
