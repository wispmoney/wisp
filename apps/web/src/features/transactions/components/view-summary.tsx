import {Link} from '@tanstack/react-router';
import type {BankTransactionTotals} from '@wisp/contracts';
import {ArrowDownUp, ChevronDown, Download} from 'lucide-react';

import {Button} from '@/components/core/button';
import {Figure} from '@/components/core/figure';
import {IconButton} from '@/components/core/icon-button';
import {Row, RowLine} from '@/components/core/row';
import {SectionHeading} from '@/components/core/section-heading';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {formatMoney, toCents} from '@/features/dashboard/utils/money';
import {missingAmountsLabel} from '@/features/reporting-currency/utils/currency-names';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';

import {useExportView} from '../hooks/use-export-view';
import {countLabel, signedAmount} from '../utils/lines';

type Totals = Pick<
  BankTransactionTotals,
  'spending' | 'income' | 'net' | 'count' | 'baseCurrency' | 'excluded'
>;

export function MissingAmounts({totals}: {totals: Totals}) {
  const missing = totals.excluded.missingBaseAmount;
  if (!totals.baseCurrency || missing === 0) return null;
  return (
    <Link
      to='/transactions'
      search={(prev) => ({...prev, baseAmount: 'MISSING' as const})}
      data-testid='missing-base-amounts-link'
      className='hit-area rounded-focus text-ink-quiet underline-offset-4 focus-inside hit-side hover:text-ink hover:underline'
    >
      {missingAmountsLabel(missing, totals.baseCurrency)}
    </Link>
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
  const only = cashFlows?.length === 1 ? cashFlows[0] : undefined;
  const figure = () => {
    if (!currency) return null;
    if (only === 'SPENDING') return {label: 'Spent', text: formatMoney(totals.spending, currency)};
    if (only === 'INCOME') return {label: 'Received', text: formatMoney(totals.income, currency)};
    return {label: 'Left over', text: signedAmount(Number(totals.net), currency)};
  };
  const money = figure();
  return (
    <span data-testid='bank-transactions-summary-strip' className='min-w-0 py-2'>
      {countLabel(totals.count)}
      {money && (
        <>
          {' · '}
          <b className='font-semibold text-ink'>
            {money.label}{' '}
            <Figure size='meta' longest={money}>
              {money.text}
            </Figure>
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
  sortLabel,
  onSort,
  onFlow,
  inactive = false,
}: {
  totals: Totals | undefined;
  settling: boolean;
  filters: BankTransactionFilterParams;
  sortLabel: string;
  onSort: (opener: HTMLElement) => void;
  onFlow: (cashFlow: 'SPENDING' | 'INCOME') => void;
  inactive?: boolean;
}) {
  const exportView = useExportView();
  const dimmed = inactive && 'opacity-50';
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
      <SectionHeading
        id='view-totals-heading'
        title='In this view'
        action={
          <IconButton
            label='Export this view'
            icon={<Download />}
            disabled={inactive || exportView.isPending}
            onClick={() => exportView.mutate(filters)}
          />
        }
      />
      <ul className={cn('@container flex flex-col', dimmed)}>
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
        <p className={cn('pt-2 font-text text-meta text-ink-quiet', dimmed)}>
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
      <Button
        variant='text'
        className={cn('mt-2 self-start', dimmed)}
        aria-haspopup='dialog'
        icon={<ArrowDownUp />}
        trailingIcon={<ChevronDown aria-hidden />}
        onClick={(event) => onSort(event.currentTarget)}
      >
        {sortLabel}
      </Button>
    </section>
  );
}
