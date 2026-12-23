import {type BankAccount, UNKNOWN_BANK} from '@wisp/contracts';

export function accountBankName(account: Pick<BankAccount, 'bankName'>) {
  return account.bankName ?? UNKNOWN_BANK;
}
