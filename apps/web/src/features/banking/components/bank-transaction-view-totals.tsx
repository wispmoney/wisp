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

/**
 * The totals on one line, each label before its figure, for the footer pinned under the list. Below 36rem only the count
 * and Net stay; figures too wide for the line move to the next one whole.
 */
export function SummaryStrip({
  totals,
  settled,
  missingLinked,
  scope,
}: ViewTotalsProps & {
  /** The dates the totals cover, such as "All dates" or "This month". */
  scope: string;
}) {
  const shown = useSettledTotals(totals, settled, scope);
  const currency = shown?.totals.baseCurrency ?? null;
  if (!shown) {
    return (
      <p className='text-body-small' aria-hidden='true'>
        <TextBone className='w-[16em]' />
      </p>
    );
  }
  const count = shown.totals.count;
  if (count === 0) return null;
  const money = currency
    ? [
        {label: 'Spent', figure: formatMoney(shown.totals.spending, currency), wide: true},
        // Green only for money that came in; nothing in reads as a plain €0.00.
        {
          label: 'Income',
          figure: signed(shown.totals.income, currency),
          income: toCents(shown.totals.income) > 0,
          wide: true,
        },
        {label: 'Net', figure: signed(shown.totals.net, currency), net: true},
      ]
    : [];
  return (
    <div
      key={shown.key}
      className='flex min-w-0 flex-1 animate-in flex-wrap items-baseline gap-x-6 gap-y-1 duration-200 fade-in motion-reduce:animate-none'
      data-testid='bank-transactions-summary-strip'
      aria-live='polite'
    >
      <dl className='flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 text-body-small'>
        {[
          {
            label: shown.scope,
            figure: `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`,
          },
          ...money,
        ].map((part) => (
          <div
            key={part.label}
            className={cn(
              'flex min-w-0 items-baseline gap-1.5',
              'wide' in part && part.wide && '@max-xl:hidden',
            )}
          >
            <dt className='text-muted-foreground'>{part.label}</dt>
            <dd
              className={cn(
                'numeric whitespace-nowrap text-foreground',
                'net' in part && part.net ? 'font-semibold' : 'font-medium',
                'income' in part && part.income && 'text-success',
              )}
            >
              {part.figure}
            </dd>
          </div>
        ))}
      </dl>
      {currency && missingLinked && settled && shown.totals.excluded.missingBaseAmount > 0 && (
        <MissingAmountsLink
          count={shown.totals.excluded.missingBaseAmount}
          currency={currency}
          className='ml-auto'
        />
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
        'inline-flex items-center gap-1.5 text-body-small text-warning underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:min-h-11 pointer-coarse:min-h-11',
        className,
      )}
      data-testid='missing-base-amounts-link'
    >
      <CircleAlert aria-hidden='true' className='size-3.5 shrink-0' />
      {missingAmountsLabel(count, currency)}
    </Link>
  );
}
