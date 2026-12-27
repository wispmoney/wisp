import type {BankTransaction} from '@wisp/contracts';

import {longestOf} from '@/utils/figure-text';
import {signedAmount} from '@/utils/format-currency';

import {type MainCurrency, secondAmount} from '../utils/transaction-lines';
import {useActiveBankAccounts} from './use-active-bank-accounts';

export function useListedAmounts(transactions: BankTransaction[], main: MainCurrency) {
  const {accountNameOf, rowAccount, awaitsAccounts} = useActiveBankAccounts();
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
