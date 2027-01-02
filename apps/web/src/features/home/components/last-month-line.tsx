import type {ScopedSpendingPace} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';

import {TextLink} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {
  type ShownPeriod,
  nameWithoutYear,
  periodSearch,
} from '@/features/banking/utils/shown-period';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useOpenerLinks} from '@/hooks/use-opener';
import {centsMoney} from '@/utils/money';

import {useEndedMonth} from '../api/use-home-reads';
import {endedWords} from '../utils/last-month';

const LONG_CENTS = 999_999;

export const LastMonthRoom = ({
  name,
  currency,
  children,
}: {
  name: string;
  currency: string;
  children?: ReactNode;
}) => (
  <div className='pt-1.5'>
    <div className='@container flex min-h-day-line items-center font-text [--figure-beside:--spacing(5)]'>
      <HoldRoom
        room={[
          <span key='longest' className='flex gap-link-gap text-link'>
            {name} ended {centsMoney(LONG_CENTS, currency)} less than usual
            <span className='size-4 shrink-0' />
          </span>,
        ]}
      >
        {children}
      </HoldRoom>
    </div>
  </div>
);

export function LastMonthLine({
  month,
  isShown,
  pace,
  currency,
  accounts,
  today,
}: {
  month: ShownPeriod;
  isShown: boolean;
  pace: ScopedSpendingPace | undefined;
  currency: string;
  accounts: string[] | undefined;
  today: string;
}) {
  const linkFrom = useOpenerLinks('spending');
  const read = useEndedMonth(
    today,
    {accounts, period: month.query},
    {enabled: isShown && Boolean(pace)},
  );
  const failure = useHeldFailure(read);
  const ended =
    isShown && pace && read.data?.baseCurrency === pace.baseCurrency ? read.data : undefined;
  const words = ended && endedWords(month, ended, today);
  const content = () => {
    if (!isShown || (ended && !words)) return null;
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
    <LastMonthRoom name={nameWithoutYear(month)} currency={currency}>
      {content()}
    </LastMonthRoom>
  );
}
