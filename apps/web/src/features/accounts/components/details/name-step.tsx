import {
  BANK_ACCOUNT_ALIAS_MAX_LENGTH,
  type BankAccount,
  type BankConnection,
} from '@wisp/contracts';

import {TextField} from '@/components/core/field';
import {nameFromBank} from '@/features/banking/utils/bank-account-name';
import {withoutAccountNumbers} from '@/utils/account-numbers';

import {useNameEdit} from '../../hooks/use-name-edit';
import {EditStep} from './edit-step';

export function NameStep({
  account,
  connection,
  footer,
  onDone,
}: {
  account: BankAccount;
  connection: BankConnection;
  footer: HTMLElement | null;
  onDone: () => void;
}) {
  const {field, edit, save, isChanged, isPending, failure} = useNameEdit(
    account,
    connection,
    onDone,
  );
  return (
    <EditStep
      footer={footer}
      save='Save name'
      busy={isPending}
      failed={failure.failed}
      disabled={!isChanged}
      onSave={() => void save()}
    >
      <TextField
        label='Account name'
        {...field}
        autoComplete='off'
        maxLength={BANK_ACCOUNT_ALIAS_MAX_LENGTH}
        placeholder={withoutAccountNumbers(nameFromBank(account))}
        busy={isPending}
        hint='Leave it empty to use the name from your bank.'
        failure={failure.inPlace}
        onChange={(event) => edit(event.target.value)}
      />
    </EditStep>
  );
}
