import type {ReportScope} from '@wisp/contracts';

import {useLocalDate} from '@/hooks/use-local-date';

import {listedNewAccounts, newAccountsWords} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

export function NewAccounts({
  accounts,
  names,
}: {
  accounts: ReportScope['newAccounts'];
  names: (id: string) => string;
}) {
  const today = useLocalDate();
  const words = newAccountsWords(accounts, names, today);
  if (accounts.length === 1) return words;
  return (
    <span className='inline-flex max-w-full items-center pointer-coarse:min-h-link'>
      <AccountsButton
        bleeds='words'
        title={words}
        names={names}
        groups={(listNames) => [{accounts: listedNewAccounts(accounts, listNames, today)}]}
      />
    </span>
  );
}
