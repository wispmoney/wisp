import {type AccountEntry, accountBalance} from './account-groups';

function listed(currencies: string[]) {
  const each = [...new Set(currencies)];
  const last = each.pop() ?? '';
  return each.length > 0 ? `${each.join(', ')} and ${last}` : last;
}

export const currenciesOf = (accounts: {id: string; currency: string}[], ids: string[]) =>
  accounts.flatMap(({id, currency}) => (ids.includes(id) ? currency : []));

export function lacksRateFor(currencies: string[]) {
  const all = listed(currencies);
  return `because an exchange rate${all && ` for ${all}`} is missing`;
}

export const noTotal = (reason: string) => `No total, ${reason}`;

export const noTotalAfter = (date: string, reason: string) => `No total after ${date}, ${reason}`;

export const noRateFor = (currencies: string[]) => `No rate for ${listed(currencies)}`;

export const currenciesWithoutRate = (shown: AccountEntry[]) =>
  shown.flatMap(({account, connection}) => {
    const amount = accountBalance(account)?.amount ?? 0;
    const isCounted = account.currency === connection.baseCurrency || amount === 0;
    return isCounted || account.currentBalanceInBaseCurrency ? [] : [account.currency];
  });
