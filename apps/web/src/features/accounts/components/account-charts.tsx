import type {BankConnection} from '@wisp/contracts';
import type {Ref} from 'react';

import {HoldRoom} from '@/components/core/hold-room';
import {Total, TotalBone} from '@/components/core/total';
import {useIsOutline} from '@/components/shared/use-outline';
import {FigureBesideReset, Reason} from '@/features/banking/components/figure-beside-reset';
import {type Money, accountBalance} from '@/features/banking/utils/account-groups';
import {
  currenciesOf,
  currenciesWithoutRate,
  lacksRateFor,
  noTotal,
} from '@/features/banking/utils/missing-rates';
import {longestFigure} from '@/features/banking/utils/reading-days';
import {useLocalDate} from '@/hooks/use-local-date';
import type {PickedDay} from '@/hooks/use-picked-day';
import {longestOf, smallCents} from '@/utils/figure-text';

import type {BalanceRange} from '../utils/balance-range';
import {shownAccounts, whyNoTotal} from '../utils/missing-total';
import {useBalanceOverTime} from './use-balance-over-time';

const PART = 'total-balance';

type TotalSectionProps = {
  connections: BankConnection[] | undefined;
  total: Money | null | undefined;
  hasBalance?: boolean;
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  pickedDay: PickedDay;
  figureRef?: Ref<HTMLDivElement>;
};

export function TotalSection({
  connections = [],
  total,
  hasBalance = true,
  range,
  onRange,
  pickedDay,
  figureRef,
}: TotalSectionProps) {
  const today = useLocalDate();
  const isLoading = total === undefined;
  const isOutline = useIsOutline();
  const shown = shownAccounts(connections);
  const counted = shown.map(({account}) => ({
    id: account.id,
    currency: account.currency,
    amountNow: accountBalance(account)?.amount ?? null,
  }));
  const hasOneCurrency = new Set(counted.map(({currency}) => currency)).size === 1;
  const {
    day,
    days,
    reading,
    label,
    isPicked,
    isLoading: isLineLoading,
    delta,
    line,
  } = useBalanceOverTime({
    part: PART,
    subject: 'Total balance',
    range,
    onRange,
    pickedDay,
    now: total ? {cents: Math.round(total.amount * 100), currency: total.currency} : undefined,
    counted,
    withoutRate: hasOneCurrency ? undefined : currenciesWithoutRate(shown),
    isWaiting: isLoading || !hasBalance,
  });
  const reason = () => {
    if (!day) return total === null ? whyNoTotal(shown, today) : undefined;
    return day.lacksRate
      ? noTotal(lacksRateFor(currenciesOf(counted, day.accountsWithoutRate)))
      : undefined;
  };
  const why = reason();
  const figure = () => {
    if (isLoading) return <TotalBone />;
    if (why) return <Reason>{why}</Reason>;
    return (
      <Total
        amount={reading.cents === null ? null : reading.cents / 100}
        currency={reading.currency!}
        longest={
          day &&
          longestOf([
            longestFigure(reading.currency, days),
            ...(total ? [smallCents(total.amount, total.currency)] : []),
          ])
        }
      />
    );
  };
  return (
    <section
      aria-label='Total balance'
      aria-busy={(!isOutline && (isLoading || (hasBalance && isLineLoading))) || undefined}
      data-opener-part={PART}
      className='@container'
      data-testid='accounts-total'
    >
      <h2 className='flex min-h-link items-center font-text text-delta text-ink-quiet'>
        <HoldRoom as='text' room={['Total balance on 28 Sep 2025']}>
          {label}
        </HoldRoom>
      </h2>
      <div ref={figureRef} className='grid min-h-reading items-center'>
        <FigureBesideReset isPicked={isPicked} onReset={pickedDay.reset}>
          <p>{figure()}</p>
        </FigureBesideReset>
      </div>
      {hasBalance && (
        <>
          {delta}
          {line}
        </>
      )}
    </section>
  );
}
