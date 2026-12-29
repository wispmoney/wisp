import type {BankAccount} from '@wisp/contracts';

export function holdsStatedBalance(
  account: Pick<
    BankAccount,
    'balanceSource' | 'balanceSourceDate' | 'balanceUpdatedAt' | 'currentBalanceAmount'
  >,
  {amount, enteredOn}: {amount: string; enteredOn: string},
) {
  const {balanceSource, balanceSourceDate, balanceUpdatedAt, currentBalanceAmount} = account;
  if (balanceSource !== 'stated' || !balanceSourceDate || balanceSourceDate < enteredOn)
    return false;
  const isAsStated = balanceUpdatedAt?.slice(0, 10) === balanceSourceDate;
  return isAsStated && Number(currentBalanceAmount) === Number(amount);
}
