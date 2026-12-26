import type {BankTransaction} from '@wisp/contracts';

import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {longestOf} from '@/utils/figure-text';

import {secondAmount, signedAmount} from '../utils/lines';

export function useListedAmounts(transactions: BankTransaction[]) {
  const {rowAccount} = useActiveBankAccounts();
  const settings = useReportingCurrency();
  const main = reportingCurrencyKnown(settings) ? settings.data : 'loading';
  const items = transactions.map((transaction) => ({
    transaction,
    account: rowAccount(transaction, transactions),
    second: secondAmount(transaction, main),
  }));
  const longest = longestOf(
    items.flatMap(({transaction, second}) => [
      {text: signedAmount(Number(transaction.amount), transaction.currency)},
      {text: second?.text ?? ''},
    ]),
  );
  return {items, longest};
}

export type ListedTransaction = ReturnType<typeof useListedAmounts>['items'][number];
