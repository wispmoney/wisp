import type {StandsOutItem} from '@wisp/contracts';

import {shortDate} from '@/features/banking/utils/account-freshness';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {
  type PriceChangeWords,
  formatAmount,
  newSeriesTitle,
  priceChangeWords,
} from '@/features/banking/utils/recurring-format';
import {wholeCents} from '@/utils/format';
import {formatMoney, toCents} from '@/utils/money';

export type StandsOutWords = {
  title: string | PriceChangeWords;
  detail: string;
};

export function standsOutWords(
  item: StandsOutItem,
  currency: string | null,
  now: number,
): StandsOutWords {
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
      return {
        title: priceChangeWords(item.series, item.priceChange),
        detail: `${formatMoney(item.amount, item.series.currency)} since ${shortDate(item.priceChange.since, now)}`,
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
        detail: transaction.date ? `${amount} on ${shortDate(transaction.date, now)}` : amount,
      };
    }
  }
}
