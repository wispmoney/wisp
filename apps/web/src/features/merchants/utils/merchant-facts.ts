import type {MerchantGroup} from '@wisp/contracts';

import {formatBankTransactionDate} from '@/features/banking/utils/formatters';
import {withoutIbans} from '@/utils/account-numbers';
import {countLabel} from '@/utils/count-label';
import {formatMoney, toCents} from '@/utils/money';

import {formatFrequency, merchantSummary} from './merchant-format';

const FEWEST_FOR_CHART = 3;

const LONGEST_DATE = formatBankTransactionDate('2026-09-30');
export const firstFacts = (): Record<string, string> => ({
  Average: formatMoney('8888.88', 'EUR'),
  'How often': 'About 8× a month',
  'First payment': LONGEST_DATE,
  'Latest payment': LONGEST_DATE,
});

const longestFacts = (): Record<string, string> => ({
  ...firstFacts(),
  'First received': LONGEST_DATE,
  'Last received': LONGEST_DATE,
});

type MerchantFact = {
  label: string;
  value: string;
  longest?: string;
  isIncome?: boolean;
};
export type MerchantTotal = {text: string; isIncome: boolean; caption: string; scope: string};

export function merchantTotal(merchant: MerchantGroup): MerchantTotal {
  const {baseCurrency, spent, received, refunded} = merchant;
  const {kind, payments, since} = merchantSummary(merchant);
  const words = (caption: string, joint = ' ') => [caption, since].filter(Boolean).join(joint);
  const scope = 'All accounts and categories, all time';
  const incoming = (amount: string) => `+${formatMoney(amount, baseCurrency)}`;
  return {
    uncounted: {text: payments, isIncome: false, caption: words('Not in totals', ' · '), scope},
    income: {
      text: incoming(received),
      isIncome: true,
      caption: words(`Received across ${payments}`),
      scope,
    },
    refund: {text: incoming(refunded), isIncome: true, caption: words('Refunded'), scope},
    spending: {
      text: formatMoney(spent, baseCurrency),
      isIncome: false,
      caption: words(`Spent across ${payments}`),
      scope,
    },
  }[kind];
}

export function merchantFacts(merchant: MerchantGroup): MerchantFact[] {
  const {baseCurrency, averagePayment, firstCountedDate, lastCountedDate, excluded} = merchant;
  const {kind, notInTotals} = merchantSummary(merchant);
  const money = (amount: string) => formatMoney(amount, baseCurrency);
  const frequency = formatFrequency(merchant);
  const isOnlyUnconverted = excluded.leftOutOrHidden === 0;
  const hasDates = kind !== 'refund' && lastCountedDate !== null;
  const dates =
    kind === 'income'
      ? {first: 'First received', only: 'Received on', last: 'Last received'}
      : {first: 'First payment', only: 'Paid on', last: 'Latest payment'};
  const isOneDay = firstCountedDate === lastCountedDate;
  const facts: (MerchantFact | false)[] = [
    averagePayment !== null && {label: 'Average', value: money(averagePayment)},
    frequency !== null && {label: 'How often', value: frequency},
    hasDates &&
      !isOneDay && {label: dates.first, value: formatBankTransactionDate(firstCountedDate)},
    hasDates && {
      label: isOneDay ? dates.only : dates.last,
      value: formatBankTransactionDate(lastCountedDate),
    },
    toCents(merchant.refunded) > 0 &&
      kind !== 'refund' && {label: 'Refunded', value: money(merchant.refunded)},
    toCents(merchant.received) > 0 &&
      kind !== 'income' && {
        label: 'Received',
        value: `+${money(merchant.received)}`,
        isIncome: true,
      },
    notInTotals > 0 &&
      (isOnlyUnconverted || kind !== 'uncounted') && {
        label: 'Not in totals',
        value: `${countLabel(notInTotals, 'transaction')}${isOnlyUnconverted ? ', not counted yet' : ''}`,
      },
  ];
  const longest = longestFacts();
  return facts
    .filter((fact) => fact !== false)
    .map((fact) => ({...fact, longest: longest[fact.label]}));
}

export function statementNames(merchant: MerchantGroup) {
  const {baseCurrency} = merchant;
  const {kind} = merchantSummary(merchant);
  const isRefundOnly = kind === 'refund';
  return [...merchant.variants]
    .sort((a, b) => b.count - a.count)
    .map(({key, count, counted, spent, received, lastDate, ...variant}) => {
      const isReceived = toCents(spent) === 0 && toCents(received) > 0;
      const isRefunded = isRefundOnly && toCents(spent) < 0;
      const isIncome = isReceived || isRefunded;
      const amount = isReceived ? received : spent;
      const text = isIncome
        ? `+${formatMoney(amount.replace('-', ''), baseCurrency)}`
        : formatMoney(amount, baseCurrency);
      return {
        key,
        name: withoutIbans(variant.name),
        count: countLabel(count, kind === 'spending' && !isIncome ? 'payment' : 'transaction'),
        lastDate,
        isIncome,
        amount: counted > 0 ? text : null,
      };
    });
}

export function hasPeriods(merchant: MerchantGroup) {
  const {kind} = merchantSummary(merchant);
  return (
    merchant.baseCurrency !== null &&
    merchant.count >= FEWEST_FOR_CHART &&
    (kind === 'income' || kind === 'spending')
  );
}
