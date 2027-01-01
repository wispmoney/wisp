import type {BankAccount, BankConnection} from '@wisp/contracts';
import type {Ref} from 'react';

import {Total, TotalBone} from '@/components/core/total';
import {useIsOutline} from '@/components/shared/use-outline';
import {FigureBesideReset, Reason} from '@/features/banking/components/figure-beside-reset';
import type {Money} from '@/features/banking/utils/account-groups';
import type {BalanceRange} from '@/features/banking/utils/balance-range';
import {
  currenciesOf,
  currenciesWithoutRate,
  lacksRateFor,
  noTotal,
} from '@/features/banking/utils/missing-rates';
import {longestFigure} from '@/features/banking/utils/reading-days';
import {useLocalDate} from '@/hooks/use-local-date';
import type {PickedDay} from '@/hooks/use-picked-day';
import {toCents} from '@/utils/cents';
import {longestOf, smallCents} from '@/utils/figure-text';

import {countedAccounts, isKnownFromToday} from '../utils/balance-readings';
import {shownAccounts, whyNoTotal} from '../utils/missing-total';
import {TotalLabel} from './total-label';
import {useBalanceOverTime} from './use-balance-over-time';

const PART = 'total-balance';

type TotalSectionProps = {
  connections: BankConnection[] | undefined;
  total: Money | null | undefined;
  hasLine?: boolean;
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  pickedDay: PickedDay;
  figureRef?: Ref<HTMLDivElement>;
  coveredFrom?: (account: BankAccount) => string | null | undefined;
};

export function TotalSection({
  connections = [],
  total,
  hasLine = true,
  range,
  onRange,
  pickedDay,
  figureRef,
  coveredFrom,
}: TotalSectionProps) {
  const today = useLocalDate();
  const isLoading = total === undefined;
  const isOutline = useIsOutline();
  const shown = shownAccounts(connections);
  const counted = countedAccounts(shown);
  const startToday = shown.map((entry) =>
    isKnownFromToday(entry, coveredFrom?.(entry.account), today),
  );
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
    now: total ? {cents: toCents(total.amount), currency: total.currency} : undefined,
    counted,
    withoutRate: hasOneCurrency ? undefined : currenciesWithoutRate(shown),
    isWaiting: isLoading || !hasLine,
    isKnownFromToday: startToday.length > 0 && startToday.every(Boolean),
    isNeverCompared: startToday.some(Boolean),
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
      aria-busy={(!isOutline && (isLoading || (hasLine && isLineLoading))) || undefined}
      data-opener-part={PART}
      className='@container'
      data-testid='accounts-total'
    >
      <TotalLabel>{label}</TotalLabel>
      <div ref={figureRef} className='grid min-h-reading items-center'>
        <FigureBesideReset isPicked={isPicked} onReset={pickedDay.reset}>
          <p>{figure()}</p>
        </FigureBesideReset>
      </div>
      {hasLine && (
        <>
          {delta}
          {line}
        </>
      )}
    </section>
  );
}
