import {Link} from '@tanstack/react-router';
import type {BankTransactionTotals} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {useState} from 'react';

import {TextBone} from '@/features/dashboard/components/loading';
import {formatMoney, toCents} from '@/features/dashboard/utils/money';
import {missingAmountsLabel} from '@/features/reporting-currency/utils/currency-names';
import {cn} from '@/utils/cn';

type Totals = Pick<
  BankTransactionTotals,
  'spending' | 'income' | 'net' | 'count' | 'baseCurrency' | 'excluded'
>;

type ViewTotalsProps = {
  totals: Totals | undefined;
  /** The totals belong to the list on screen; until then the last settled ones stay. */
  settled: boolean;
  missingLinked: boolean;
};

/**
 * The last totals that matched the list on screen, with the dates they cover. While the list and its totals refetch
 * they stay, then swap once both have arrived, so the figures and their dates change once, in place, instead of jumping
 * as each lands. The key changes, and the line fades in again, only with the figures.
 */
function useSettledTotals(totals: Totals | undefined, settled: boolean, scope: string) {
  const [shown, setShown] = useState<{totals: Totals; scope: string} | null>(
    settled && totals ? {totals, scope} : null,
  );
  const keyOf = (value: Totals) =>
    [
      value.count,
      value.spending,
      value.income,
      value.baseCurrency,
      value.excluded.missingBaseAmount,
    ].join(' ');
  if (
    settled &&
    totals &&
    (!shown || keyOf(totals) !== keyOf(shown.totals) || scope !== shown.scope)
  )
    setShown({totals, scope});
  return shown && {...shown, key: keyOf(shown.totals)};
}

const signed = (value: string, currency: string) =>
  `${toCents(value) > 0 ? '+' : ''}${formatMoney(value, currency)}`;

export function SummaryStrip({
  totals,
  settled,
  missingLinked,
  scope,
  align = 'start',
}: ViewTotalsProps & {
  /** The dates the totals cover, such as "All dates" or "This month". */
  scope: string;
  align?: 'start' | 'end';
}) {
  const shown = useSettledTotals(totals, settled, scope);
  const currency = shown?.totals.baseCurrency ?? null;
  if (!shown) {
    return (
      <p className='text-body' aria-hidden='true'>
        <TextBone className='w-[10em]' />
      </p>
    );
  }
  const count = shown.totals.count;
  if (count === 0) return null;
  const money = currency
    ? [
        {label: 'Spent', figure: formatMoney(shown.totals.spending, currency)},
        // Green only for money that came in; nothing in reads as a plain €0.00.
        {
          label: 'Income',
          figure: signed(shown.totals.income, currency),
          income: toCents(shown.totals.income) > 0,
        },
        {label: 'Net', figure: signed(shown.totals.net, currency), net: true},
      ]
    : [];
  return (
    <div
      key={shown.key}
      className={cn(
        '@container grid animate-in gap-0.5 duration-200 fade-in motion-reduce:animate-none',
        align === 'end' ? 'justify-items-end' : 'justify-items-start',
      )}
      data-testid='bank-transactions-summary-strip'
      aria-live='polite'
    >
      {/* Each figure under its label, whole; figures too wide for one row move to the next. A narrow list drops Net. */}
      <dl
        className={cn(
          'flex w-full flex-wrap gap-x-6 gap-y-2 justify-self-stretch',
          align === 'end' && 'justify-end',
        )}
      >
        {[
          {
            label: shown.scope,
            figure: `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`,
          },
          ...money,
        ].map((part) => (
          <div
            key={part.label}
            className={cn('grid gap-0.5', 'net' in part && part.net && '@max-md:hidden')}
          >
            <dt className='text-label text-muted-foreground'>{part.label}</dt>
            <dd
              className={cn(
                'numeric text-body whitespace-nowrap text-foreground',
                'net' in part && part.net ? 'font-semibold' : 'font-medium',
                'income' in part && part.income && 'text-success',
              )}
            >
              {part.figure}
            </dd>
          </div>
        ))}
      </dl>
      {currency && missingLinked && shown.totals.excluded.missingBaseAmount > 0 && (
        <MissingAmountsLink count={shown.totals.excluded.missingBaseAmount} currency={currency} />
      )}
    </div>
  );
}

function MissingAmountsLink({
  count,
  currency,
  className,
}: {
  count: number;
  currency: string;
  className?: string;
}) {
  return (
    <Link
      to='/transactions'
      search={(prev) => ({...prev, baseAmount: 'MISSING' as const})}
      className={cn(
        'inline-flex items-center gap-1.5 text-body-small text-warning underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      data-testid='missing-base-amounts-link'
    >
      <CircleAlert aria-hidden='true' className='size-3.5 shrink-0' />
      {missingAmountsLabel(count, currency)}
    </Link>
  );
}
