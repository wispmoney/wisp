import type {ScopedSpendingPace} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';

import {TextLink} from '@/components/core/button';
import {WordBone} from '@/components/core/line-bone';
import {
  type ShownPeriod,
  nameWithoutYear,
  periodSearch,
} from '@/features/banking/utils/shown-period';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useOpenerLinks} from '@/hooks/use-opener';

import {useEndedMonth} from '../api/use-home-reads';
import {endedWords} from '../utils/last-month';

export function LastMonthLine({
  month,
  pace,
  accounts,
  today,
}: {
  month: ShownPeriod;
  pace: ScopedSpendingPace | undefined;
  accounts: string[] | undefined;
  today: string;
}) {
  const linkFrom = useOpenerLinks('spending');
  const read = useEndedMonth(today, {accounts, period: month.query}, {enabled: Boolean(pace)});
  const failure = useHeldFailure(read);
  const ended = pace && read.data?.baseCurrency === pace.baseCurrency ? read.data : undefined;
  const words = ended && endedWords(month, ended, today);
  if (ended && !words) return null;
  const content = () => {
    if (words)
      return (
        <TextLink
          {...linkFrom('last-month', {
            to: '/',
            search: {accounts, ...periodSearch(month.query)},
          })}
          trailingIcon={<ChevronRight aria-hidden />}
        >
          {words}
        </TextLink>
      );
    if (failure)
      return (
        <p className='text-link text-ink-quiet'>Couldn't load how {nameWithoutYear(month)} ended</p>
      );
    return <WordBone className='w-64 text-link' />;
  };
  return (
    <div className='@container mt-1.5 flex min-h-day-line items-center font-text [--figure-beside:--spacing(5)]'>
      {content()}
    </div>
  );
}
