import type {ReportScope} from '@wisp/contracts';

import {listedNewAccounts, newAccountsWords} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

export function NewAccounts({
  accounts,
  names,
  today,
}: {
  accounts: ReportScope['newAccounts'];
  names: (id: string) => string;
  today?: string;
}) {
  const words = newAccountsWords(accounts, names, today);
  if (accounts.length === 1) return words;
  return (
    <span className='inline-flex max-w-full items-center pointer-coarse:min-h-link'>
      <AccountsButton
        height='line'
        title={words}
        names={names}
        groups={(listNames) => [{accounts: listedNewAccounts(accounts, listNames, today)}]}
      />
    </span>
  );
}
