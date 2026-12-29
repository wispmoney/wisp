import type {BankConnection} from '@wisp/contracts';

import type {AccountEntry} from '@/features/banking/utils/account-groups';
import {currenciesWithoutRate, lacksRateFor, noTotal} from '@/features/banking/utils/missing-rates';
import {longDayLabel} from '@/utils/day-labels';

export const shownAccounts = (connections: BankConnection[]): AccountEntry[] =>
  connections.flatMap((connection) =>
    connection.bankAccounts
      .filter(({isHidden}) => !isHidden)
      .map((account) => ({account, connection})),
  );

export function whyNoTotal(shown: AccountEntry[], today: string) {
  const lacking = currenciesWithoutRate(shown);
  return lacking.length > 0
    ? noTotal(lacksRateFor(lacking))
    : `No balance known for ${longDayLabel(today)}`;
}
