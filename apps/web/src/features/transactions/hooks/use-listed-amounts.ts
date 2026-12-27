import type {BankTransaction} from '@wisp/contracts';

import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {longestOf} from '@/utils/figure-text';
import {signedAmount} from '@/utils/format-currency';

import {secondAmount} from '../utils/lines';

export function useListedAmounts(transactions: BankTransaction[]) {
  const {accountNameOf, rowAccount, awaitsAccounts} = useActiveBankAccounts();
  const settings = useReportingCurrency();
  const main = reportingCurrencyKnown(settings) ? settings.data : 'loading';
  const isAccountAwaited = awaitsAccounts(transactions);
  const items = transactions.map((transaction) => ({
    transaction,
    account: isAccountAwaited ? accountNameOf(transaction) : rowAccount(transaction, transactions),
    isAccountAwaited,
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
