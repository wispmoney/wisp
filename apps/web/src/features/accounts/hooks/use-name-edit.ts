import type {BankAccount, BankConnection} from '@wisp/contracts';
import {useState} from 'react';

import {accountName} from '@/features/banking/utils/bank-account-name';
import {useUpdateBankAccount} from '@/features/file-import/api/use-bank-account-settings';
import {useFailureInPlace} from '@/hooks/use-failure-report';

const RENAME_FAILED = "Couldn't rename the account. Try again.";

export const nameFromBank = (account: BankAccount) => accountName({...account, alias: null});

function aliasOf(typed: string, account: BankAccount) {
  const name = typed.trim();
  return name === '' || name === nameFromBank(account) ? null : name;
}

export function useNameEdit(account: BankAccount, connection: BankConnection, onDone: () => void) {
  const [draft, setDraft] = useState(accountName(account));
  const failure = useFailureInPlace(RENAME_FAILED);
  const {updateBankAccount, isPending} = useUpdateBankAccount({failsInPlace: true});
  const alias = aliasOf(draft, account);
  const isChanged = alias !== account.alias;

  const save = async () => {
    if (isPending || !isChanged) return;
    const report = failure.attempt();
    try {
      await updateBankAccount({connectionId: connection.id, accountId: account.id, alias});
      onDone();
    } catch (error) {
      report(error);
    }
  };
  const edit = (next: string) => {
    setDraft(next);
    failure.giveWay();
  };
  return {draft, edit, save, isChanged, isPending, failure};
}
