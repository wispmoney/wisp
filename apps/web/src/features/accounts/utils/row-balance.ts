import {type AccountEntry, accountBalance} from '@/features/banking/utils/account-groups';
import {formatMoney} from '@/utils/money';

export function convertedText({account, connection}: AccountEntry) {
  const balance = accountBalance(account);
  const {currentBalanceInBaseCurrency: converted} = account;
  if (!balance?.amount || !connection.baseCurrency || !converted) return undefined;
  if (account.currency === connection.baseCurrency) return undefined;
  return formatMoney(Number(converted), connection.baseCurrency);
}

export const balanceText = ({account}: AccountEntry) => {
  const balance = accountBalance(account);
  return balance ? formatMoney(balance.amount, balance.currency) : '—';
};
