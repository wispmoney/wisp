import {type BankAccount, type BankConnection, realAccountName} from '@wisp/contracts';
import {useState} from 'react';

import {useUpdateBankAccount} from '@/features/banking/api/use-bank-account-settings';
import {useNameField} from '@/features/banking/hooks/use-name-field';
import {aliasOf} from '@/features/banking/utils/bank-account-name';
import {useFailureInPlace} from '@/hooks/use-failure-report';

const RENAME_FAILED = "Couldn't rename the account. Try again.";

export function useNameEdit(account: BankAccount, connection: BankConnection, onDone: () => void) {
  const [draft, setDraft] = useState(realAccountName(account));
  const field = useNameField(draft);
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
  return {field, edit, save, isChanged, isPending, failure};
}
