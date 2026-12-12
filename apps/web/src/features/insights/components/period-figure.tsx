import type {ReactNode} from 'react';

import {TextBone} from '@/features/dashboard/components/loading';
import {wholeCents} from '@/features/dashboard/utils/format';

/** A period's headline figure over how it compares; without `figure`, the same lines with their values loading. */
export function PeriodFigure({
  name,
  label,
  counted,
  figure,
  note,
  testId,
}: {
  /** Names the period, for screen readers. */
  name: string;
  /** The visible line, without the period the header names. */
  label: string;
  /** The last counted day, while it stands in for the period's own end. */
  counted: string | undefined;
  figure: string | undefined;
  note: ReactNode;
  testId: string;
}) {
  return (
    <section
      aria-label={name}
      aria-busy={figure === undefined || undefined}
      data-testid={testId}
      className='min-w-0'
    >
      <p className='text-body-small text-muted-foreground'>
        {label}
        {counted && ` so far, to ${counted}`}
      </p>
      <p className='mt-1 numeric text-3xl leading-9 font-semibold tracking-tight @max-[15rem]:text-2xl'>
        {figure ?? <TextBone className='w-[3.5em]' />}
      </p>
      <p className='mt-1 min-h-[1lh] text-body-small text-muted-foreground'>
        {figure === undefined ? <TextBone className='w-[15em]' /> : note}
      </p>
    </section>
  );
}

export function FigureComparison({
  change,
  against,
  currency,
  moreIsGood = false,
}: {
  /** Cents; null without anything to compare with. */
  change: number | null;
  against: ReactNode;
  currency: string | null;
  moreIsGood?: boolean;
}) {
  if (change === null) return <>Not enough history to compare with {against}</>;
  if (change === 0) return <>About the same as {against}</>;
  return (
    <>
      <span className={change > 0 === moreIsGood ? 'text-success' : 'text-warning'}>
        {wholeCents(Math.abs(change), currency)} {change > 0 ? 'more' : 'less'}
      </span>{' '}
      than {against}
    </>
  );
}
