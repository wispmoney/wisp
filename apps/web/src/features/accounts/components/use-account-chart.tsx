import type {BankAccount} from '@wisp/contracts';

import {HoldRoom} from '@/components/core/hold-room';
import {ResetButton} from '@/features/banking/components/figure-beside-reset';
import {accountBalance} from '@/features/banking/utils/account-groups';
import {useLocalDate} from '@/hooks/use-local-date';
import {usePickedDay} from '@/hooks/use-picked-day';
import {useKeepInEntry, useShownEntry} from '@/hooks/use-shown-entry';
import {formatCurrency} from '@/utils/format-currency';

import {type BalanceRange, isOutOfDate} from '../utils/balance-range';
import {useBalanceOverTime} from './use-balance-over-time';

declare module '@tanstack/react-router' {
  interface HistoryState {
    accountLine?: {accountId: string; range: BalanceRange; day?: string};
  }
}

const PART = 'account-balance';

export function useAccountChart({
  account,
  coveredThrough,
}: {
  account: BankAccount;
  coveredThrough?: string | null;
}) {
  const today = useLocalDate();
  const keep = useKeepInEntry();
  const {accountLine} = useShownEntry();
  const saved = accountLine?.accountId === account.id ? accountLine : undefined;
  const range = saved?.range ?? '1y';
  const keptWith = (range: BalanceRange, day?: string) => ({
    state: {accountLine: {accountId: account.id, range, day}},
  });
  const pickedDay = usePickedDay(saved?.day, (day) => keptWith(range, day));
  const balance = accountBalance(account);
  const {day, days, reading, label, isPicked, delta, line} = useBalanceOverTime({
    part: PART,
    subject: 'Balance',
    range,
    onRange: (next) => void keep(keptWith(next)),
    pickedDay,
    now: balance
      ? {cents: Math.round(balance.amount * 100), currency: balance.currency}
      : undefined,
    counted: [{id: account.id, currency: account.currency, amountNow: balance?.amount ?? null}],
    account: {
      id: account.id,
      coveredThrough,
      isAskedAlone:
        !account.isHidden &&
        coveredThrough !== null &&
        !(coveredThrough && isOutOfDate(coveredThrough, today)),
    },
  });
  const figureOf = (cents: number | null) =>
    cents === null ? '—' : formatCurrency(cents / 100, account.currency);
  const chart = (
    <section aria-label='Balance' data-opener-part={PART} className='@container'>
      <div className='flex items-baseline justify-between gap-x-4 font-text text-delta text-ink-quiet'>
        <p>
          <HoldRoom as='text' room={['Balance on 28 Sep 2025']}>
            {label}
          </HoldRoom>
        </p>
        <ResetButton isPicked={isPicked} onReset={pickedDay.reset} />
      </div>
      {delta}
      {line}
    </section>
  );
  return {
    figure: day && figureOf(reading.cents),
    longest: day ? Math.max(...days.map(({through}) => figureOf(through).length)) : 0,
    chart,
  };
}
