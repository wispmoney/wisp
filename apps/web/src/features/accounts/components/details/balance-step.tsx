import type {BankAccount} from '@wisp/contracts';

import {AmountField} from '@/components/core/field';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {BALANCE_HELP, balanceLabel} from '@/features/file-import/utils/balance-copy';

import {useBalanceEdit} from '../../hooks/use-balance-edit';
import {EditStep} from './edit-step';

export function BalanceStep({
  account,
  footer,
  onDone,
}: {
  account: BankAccount;
  footer: HTMLElement | null;
  onDone: () => void;
}) {
  const name = useAccountName()(account);
  const {field, edit, save, isChanged, isPending, isWrong, failed, failure} = useBalanceEdit(
    account,
    onDone,
  );
  return (
    <EditStep
      footer={footer}
      save='Save balance'
      busy={isPending}
      failed={failed}
      disabled={!isChanged}
      onSave={() => void save()}
    >
      <AmountField
        label={balanceLabel(name)}
        currency={account.currency}
        {...field}
        busy={isPending}
        refused={isWrong}
        hint={BALANCE_HELP}
        failure={failure}
        onChange={(event) => edit(event.target.value)}
      />
    </EditStep>
  );
}
