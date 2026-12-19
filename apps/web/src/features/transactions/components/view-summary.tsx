import {Link} from '@tanstack/react-router';
import type {BankTransactionTotals} from '@wisp/contracts';
import {ArrowDownLeft, ArrowUpRight, Download, Scale} from 'lucide-react';

import {Button} from '@/components/core/button';
import {IconButton} from '@/components/core/icon-button';
import {Row} from '@/components/core/row';
import {SectionHeading} from '@/components/core/section-heading';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {formatMoney, toCents} from '@/features/dashboard/utils/money';
import {missingAmountsLabel} from '@/features/reporting-currency/utils/currency-names';

import {useExportView} from '../hooks/use-export-view';
import {signedAmount} from '../utils/lines';

type Totals = Pick<
  BankTransactionTotals,
  'spending' | 'income' | 'net' | 'count' | 'baseCurrency' | 'excluded'
>;

const countLabel = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`;

export function MissingAmounts({totals}: {totals: Totals}) {
  const missing = totals.excluded.missingBaseAmount;
  if (!totals.baseCurrency || missing === 0) return null;
  return (
    <Link
      to='/transactions'
      search={(prev) => ({...prev, baseAmount: 'MISSING' as const})}
      data-testid='missing-base-amounts-link'
      className='rounded-focus text-ink-quiet underline-offset-4 hover:text-ink hover:underline'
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
    if (only === 'SPENDING') return `Spent ${formatMoney(totals.spending, currency)}`;
    if (only === 'INCOME') return `Received ${formatMoney(totals.income, currency)}`;
    return `Net ${signedAmount(Number(totals.net), currency)}`;
  };
  const money = figure();
  return (
    <span data-testid='bank-transactions-summary-strip' className='min-w-0 truncate'>
      {countLabel(totals.count)}
      {money && (
        <>
          {' · '}
          <b className='font-semibold text-ink'>{money}</b>
        </>
      )}
    </span>
  );
}

const FLOW_ICON = 'size-glyph shrink-0 icon-stroke text-ink-soft';

const FLOWS = [
  {cashFlow: 'SPENDING', label: 'Spending', icon: ArrowUpRight},
  {cashFlow: 'INCOME', label: 'Income', icon: ArrowDownLeft},
] as const;

export function ViewTotals({
  totals,
  settling,
  filters,
  sortLabel,
  onSort,
  onFlow,
}: {
  totals: Totals | undefined;
  settling: boolean;
  filters: BankTransactionFilterParams;
  sortLabel: string;
  onSort: (opener: HTMLElement) => void;
  onFlow: (cashFlow: 'SPENDING' | 'INCOME') => void;
}) {
  const exportView = useExportView();
  const currency = totals?.baseCurrency ?? null;
  const money = (value: string) => (currency ? formatMoney(value, currency) : '');
  return (
    <section aria-labelledby='view-totals-heading' className='flex flex-col'>
      <SectionHeading
        id='view-totals-heading'
        title='In this view'
        action={
          <IconButton
            label='Export this view'
            icon={<Download />}
            disabled={exportView.isPending}
            onClick={() => exportView.mutate(filters)}
          />
        }
      />
      <ul className='flex flex-col'>
        {FLOWS.map(({cashFlow, label, icon: Icon}) => (
          <li key={cashFlow}>
            <Row
              selected={filters.cashFlows?.length === 1 && filters.cashFlows[0] === cashFlow}
              onClick={() => onFlow(cashFlow)}
              leading={<Icon aria-hidden className={FLOW_ICON} />}
              title={label}
              value={totals ? money(cashFlow === 'SPENDING' ? totals.spending : totals.income) : ''}
              incoming={cashFlow === 'INCOME' && totals !== undefined && toCents(totals.income) > 0}
            />
          </li>
        ))}
        <li className='grid min-h-row grid-cols-[minmax(0,1fr)_max-content] items-center gap-row-gap font-text text-row text-ink tabular-nums'>
          <span className='flex items-center gap-3'>
            <Scale aria-hidden className={FLOW_ICON} />
            Net
          </span>
          <span className='text-right text-amount whitespace-nowrap'>
            {totals && currency ? signedAmount(Number(totals.net), currency) : ''}
          </span>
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
      <Button
        variant='text'
        className='mt-2 self-start'
        aria-haspopup='dialog'
        onClick={(event) => onSort(event.currentTarget)}
      >
        {sortLabel}
      </Button>
    </section>
  );
}
