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
import {withoutIbans} from '@/utils/account-numbers';
import {toCents} from '@/utils/cents';
import {DOT} from '@/utils/dotted';
import {wholeCents} from '@/utils/format';
import {unlessHidden} from '@/utils/hidden-amounts';
import {formatMoney} from '@/utils/money';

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
      const soFar = `So far, to ${shortDate(item.through, now)}`;
      if (item.isNew) {
        const title = `${categoryLabel(item.category)} is new this month`;
        return {
          title: unlessHidden(`${title}: ${wholeCents(spent, currency)}`, title),
          detail: soFar,
        };
      }
      const usual = toCents(item.usual);
      const gap = wholeCents(Math.abs(spent - usual), currency);
      const side = item.kind === 'CATEGORY_ABOVE' ? 'above' : 'below';
      return {
        title: unlessHidden(
          `${categoryLabel(item.category)} is ${gap} ${side} usual`,
          `${categoryLabel(item.category)} is ${side} usual`,
        ),
        detail: unlessHidden(
          `${wholeCents(spent, currency)} so far${DOT}usually ${wholeCents(usual, currency)} by ${shortDate(item.through, now)}`,
          soFar,
        ),
      };
    }
    case 'PRICE_RISE': {
      return {
        title: priceChangeWords(item.series, item.priceChange),
        detail: unlessHidden(
          `${formatMoney(item.amount, item.series.currency)} since ${shortDate(item.priceChange.since, now)}`,
          `Since ${shortDate(item.priceChange.since, now)}`,
        ),
      };
    }
    case 'NEW_SERIES':
      return {
        title: newSeriesTitle(withoutIbans(item.series.name), item.series.direction),
        detail: unlessHidden(
          `${formatAmount(item.series)}${DOT}first on ${shortDate(item.firstDate, now)}`,
          `First on ${shortDate(item.firstDate, now)}`,
        ),
      };
    case 'ONE_OFF': {
      const {transaction} = item;
      const amount = formatMoney(Math.abs(Number(transaction.amountInBaseCurrency)), currency);
      return {
        title: `One-off purchase: ${resolveBankTransactionDisplayTitle(transaction)}`,
        detail: transaction.date
          ? unlessHidden(
              `${amount} on ${shortDate(transaction.date, now)}`,
              `On ${shortDate(transaction.date, now)}`,
            )
          : amount,
      };
    }
  }
}
