import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {TextBone} from '@/features/dashboard/components/loading';
import {wholeCents} from '@/features/dashboard/utils/format';
import {toCents} from '@/features/dashboard/utils/money';

import {totalChange} from '../utils/spending-changes';
import {type SpendingPeriod, comparisonName, formatDay} from '../utils/spending-period';

/** The period's spending and how it compares; without `spending`, the same lines with their values loading. */
export function SpendingFigure({
  period,
  spending,
  comparison,
}: {
  period: SpendingPeriod;
  spending: PeriodSpending | undefined;
  comparison: SpendingComparison;
}) {
  // The last counted day, while it stands in for the period's own end.
  const counted =
    spending?.through && (period.running || spending.through < period.end)
      ? formatDay(spending.through)
      : undefined;
  return (
    <section
      aria-label={`Spent in ${period.label}`}
      aria-busy={!spending || undefined}
      data-testid='spending-figure'
    >
      <p className='text-body-small text-muted-foreground'>
        Spent in {period.label}
        {counted && `, up to ${counted}`}
      </p>
      <p className='mt-1 numeric text-3xl leading-9 font-semibold tracking-tight'>
        {spending ? (
          wholeCents(toCents(spending.total.spending), spending.baseCurrency)
        ) : (
          <TextBone className='w-[3.5em]' />
        )}
      </p>
      <p className='mt-1 text-body-small text-muted-foreground'>
        {spending ? (
          <Comparison
            change={totalChange(spending, comparison)}
            against={comparisonName(period, comparison)}
            by={counted && ` by ${counted}`}
            currency={spending.baseCurrency}
          />
        ) : (
          <TextBone className='w-[15em]' />
        )}
      </p>
    </section>
  );
}

function Comparison({
  change,
  against,
  by,
  currency,
}: {
  change: number | null;
  against: string;
  by: ReactNode;
  currency: string | null;
}) {
  if (change === null) return <>Not enough history to compare with {against}</>;
  if (change === 0)
    return (
      <>
        About the same as {against}
        {by}
      </>
    );
  return (
    <>
      <span className={change > 0 ? 'text-warning' : 'text-success'}>
        {wholeCents(Math.abs(change), currency)} {change > 0 ? 'more' : 'less'}
      </span>{' '}
      than {against}
      {by}
    </>
  );
}
