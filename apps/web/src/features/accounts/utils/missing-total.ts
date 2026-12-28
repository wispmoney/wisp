import type {BankConnection} from '@wisp/contracts';

import {type AccountEntry, accountBalance} from '@/features/banking/utils/account-groups';
import {lacksRateFor, noTotal} from '@/features/banking/utils/missing-rates';
import {longDayLabel} from '@/utils/day-labels';

export const ALL_HIDDEN = 'All your accounts are hidden. Show one to see your total.';

export const shownAccounts = (connections: BankConnection[]): AccountEntry[] =>
  connections.flatMap((connection) =>
    connection.bankAccounts
      .filter(({isHidden}) => !isHidden)
      .map((account) => ({account, connection})),
  );

export function whyNoTotal(shown: AccountEntry[], today: string) {
  if (shown.length === 0) return ALL_HIDDEN;
  const lacking = shown.flatMap(({account, connection}) => {
    const amount = accountBalance(account)?.amount ?? 0;
    const isCounted = account.currency === connection.baseCurrency || amount === 0;
    return isCounted || account.currentBalanceInBaseCurrency ? [] : [account.currency];
  });
  return lacking.length > 0
    ? noTotal(lacksRateFor(lacking))
    : `No balance known for ${longDayLabel(today)}`;
}
