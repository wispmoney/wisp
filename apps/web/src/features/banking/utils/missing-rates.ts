import type {FittingTexts} from '@/components/core/fitting-text';

import {type AccountEntry, accountBalance} from './account-groups';

const namesOf = (currencies: string[]) => [...new Set(currencies)].sort();

function listed(currencies: string[]) {
  const each = namesOf(currencies);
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

export const lineStopsAfter = (date: string, reason: string) =>
  `The line stops after ${date}, ${reason}`;

export function noRateFor(currencies: string[]): FittingTexts {
  const count = namesOf(currencies).length;
  const all = {text: `No rate for ${listed(currencies)}`};
  if (count < 2) return [all];
  return [all, {text: `No rate for ${count} currencies`}, {text: `${count} rates missing`}];
}

export const currenciesWithoutRate = (shown: AccountEntry[]) =>
  shown.flatMap(({account, connection}) => {
    const amount = accountBalance(account)?.amount ?? 0;
    const isCounted = account.currency === connection.baseCurrency || amount === 0;
    return isCounted || account.currentBalanceInBaseCurrency ? [] : [account.currency];
  });
