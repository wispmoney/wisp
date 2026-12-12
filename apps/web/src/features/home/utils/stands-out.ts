import type {StandsOutItem} from '@wisp/contracts';

import {shortDate} from '@/features/accounts/utils/account-freshness';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {
  formatAmount,
  newSeriesTitle,
  priceChangeTitle,
} from '@/features/banking/utils/recurring-format';
import {categoryLabel, wholeCents} from '@/features/dashboard/utils/format';
import {formatMoney, toCents} from '@/features/dashboard/utils/money';

/** A line's words. `currency` is the one the totals are in; a recurring payment keeps its own. */
export function standsOutWords(
  item: StandsOutItem,
  currency: string | null,
  now: number,
): {title: string; detail: string} {
  switch (item.kind) {
    case 'CATEGORY_ABOVE':
    case 'CATEGORY_BELOW': {
      const spent = toCents(item.spending);
      const usual = toCents(item.usual);
      const gap = wholeCents(Math.abs(spent - usual), currency);
      const side = item.kind === 'CATEGORY_ABOVE' ? 'above' : 'below';
      return {
        title: `${categoryLabel(item.category)} is ${gap} ${side} usual`,
        detail: `${wholeCents(spent, currency)} so far · usually ${wholeCents(usual, currency)} by ${shortDate(item.through, now)}`,
      };
    }
    case 'PRICE_RISE': {
      const {latestAmount, currency: own} = item.series;
      return {
        title: priceChangeTitle(item.series, item.priceChange),
        detail: `Now ${formatMoney(latestAmount, own)} since ${shortDate(item.priceChange.since, now)}`,
      };
    }
    case 'NEW_SERIES':
      return {
        title: newSeriesTitle(item.series.name),
        detail: `${formatAmount(item.series)} · first on ${shortDate(item.firstDate, now)}`,
      };
    case 'ONE_OFF': {
      const {transaction} = item;
      const amount = formatMoney(Math.abs(Number(transaction.amountInBaseCurrency)), currency);
      return {
        title: `One-off purchase: ${resolveBankTransactionDisplayTitle(transaction)}`,
        detail: [
          transaction.date ? `${amount} on ${shortDate(transaction.date, now)}` : amount,
          ...(transaction.category ? [categoryLabel(transaction.category)] : []),
        ].join(' · '),
      };
    }
  }
}
