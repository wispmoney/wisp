import type {
  BankTransactionBreakdownPart,
  CashFlowInterval,
  ScopedBankTransactionBreakdown,
} from '@wisp/contracts';

import type {ShownPeriod} from '@/features/banking/utils/shown-period';
import {toCents} from '@/utils/money';

export const sourcesInterval = ({interval}: ShownPeriod): CashFlowInterval =>
  interval === 'custom' ? 'year' : interval;

export type IncomeSource = {source: BankTransactionBreakdownPart; cents: number};

export function incomeSources({periods}: ScopedBankTransactionBreakdown): IncomeSource[] | null {
  if (periods.every(({total}) => total === null)) return null;
  const byKey = new Map<string, IncomeSource>();
  for (const source of [...periods].reverse().flatMap(({parts}) => parts)) {
    const found = byKey.get(source.key);
    const cents = toCents(source.amount);
    if (found) found.cents += cents;
    else byKey.set(source.key, {source, cents});
  }
  return [...byKey.values()]
    .filter(({cents}) => cents !== 0)
    .sort((one, other) => other.cents - one.cents);
}
