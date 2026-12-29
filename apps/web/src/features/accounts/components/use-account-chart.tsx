import type {BankAccount} from '@wisp/contracts';

import {EmptyText} from '@/components/core/empty-text';
import {HoldRoom} from '@/components/core/hold-room';
import {ResetButton} from '@/features/banking/components/figure-beside-reset';
import {useHasLine} from '@/features/banking/hooks/use-has-line';
import {accountBalance} from '@/features/banking/utils/account-groups';
import type {BalanceRange} from '@/features/banking/utils/balance-range';
import {usePickedDay} from '@/hooks/use-picked-day';
import {useKeepInEntry, useShownEntry} from '@/hooks/use-shown-entry';
import {longestOf} from '@/utils/figure-text';
import {formatMoney} from '@/utils/money';

import {hasLineOf} from '../utils/balance-readings';
import {useBalanceOverTime} from './use-balance-over-time';

declare module '@tanstack/react-router' {
  interface HistoryState {
    accountLine?: {accountId: string; range: BalanceRange; day?: string};
  }
}

const PART = 'account-balance';

export function useAccountChart(account: BankAccount) {
  const keep = useKeepInEntry();
  const {accountLine} = useShownEntry();
  const saved = accountLine?.accountId === account.id ? accountLine : undefined;
  const range = saved?.range ?? '1y';
  const keptWith = (range: BalanceRange, day?: string) => ({
    state: {accountLine: {accountId: account.id, range, day}},
  });
  const pickedDay = usePickedDay(saved?.day, (day) => keptWith(range, day));
  const balance = accountBalance(account);
  const counted = [
    {id: account.id, currency: account.currency, amountNow: balance?.amount ?? null},
  ];
  const hasLine = useHasLine({
    isAsked: !balance,
    onlyAccount: account.id,
    hasLineIn: (all) => hasLineOf(all, counted),
  });
  const {day, days, reading, label, isPicked, delta, line} = useBalanceOverTime({
    part: PART,
    subject: 'Balance',
    range,
    onRange: (next) => void keep(keptWith(next)),
    pickedDay,
    now: balance
      ? {cents: Math.round(balance.amount * 100), currency: balance.currency}
      : undefined,
    counted,
    onlyAccount: account.id,
    isWaiting: !hasLine,
  });
  const figureOf = (cents: number | null) =>
    cents === null ? '—' : formatMoney(cents / 100, account.currency);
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
      {hasLine === false ? (
        <EmptyText
          title='No balance known yet'
          detail='It appears once your bank or a file gives one.'
        />
      ) : (
        <>
          {delta}
          {line}
        </>
      )}
    </section>
  );
  return {
    figure: day && figureOf(reading.cents),
    longest: day && longestOf(days.map(({through}) => ({text: figureOf(through)}))),
    chart,
  };
}
