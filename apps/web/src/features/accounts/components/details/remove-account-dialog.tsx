import {useIsMutating} from '@tanstack/react-query';
import type {BankAccount, BankConnection} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {Dialog} from '@/components/core/dialog';
import {FactsList} from '@/components/core/facts-list';
import {FailedLoad} from '@/components/core/failed-load';
import {notice} from '@/components/core/notice';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {
  REMOVE_BANK_ACCOUNT_KEY,
  useRemoveBankAccount,
  useUpdateBankAccount,
} from '@/features/file-import/api/use-bank-account-settings';
import type {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureReport} from '@/hooks/use-failure-report';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {countLabel} from '@/utils/count-label';
import {offlineReason} from '@/utils/offline-reason';

import type {useAccountTransactions} from '../../api/use-account-transactions';
import {isDeleteTyped} from '../../utils/delete-word';
import {ConfirmDelete} from './confirm-delete';

type RemoveAccountDialogProps = {
  account: BankAccount;
  connection: BankConnection;
  imports: ReturnType<typeof useBankImports>;
  transactions: ReturnType<typeof useAccountTransactions>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved: () => void;
};

export function RemoveAccountDialog({
  account,
  connection,
  imports,
  transactions,
  open,
  onOpenChange,
  onRemoved,
}: RemoveAccountDialogProps) {
  const name = useAccountName()(account);
  const online = useIsOnline();
  const [typed, setTyped] = useState('');
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setTyped('');
  }
  const deleting = useFailureReport(`Couldn't delete ${name}. Try again in a moment.`, {
    toastId: `account-remove-failed-${account.id}`,
  });
  const hiding = useFailureReport(`Couldn't hide ${name}. Try again in a moment.`, {
    toastId: `account-hidden-failed-${account.id}`,
  });
  const {trackOpen: trackDeleting} = deleting;
  const {trackOpen: trackHiding} = hiding;
  useEffect(() => {
    trackDeleting(open);
    trackHiding(open);
  }, [open, trackDeleting, trackHiding]);
  const {removeBankAccount} = useRemoveBankAccount();
  const {updateBankAccount, isPending: isHiding} = useUpdateBankAccount();
  const isDeleting =
    useIsMutating({
      mutationKey: REMOVE_BANK_ACCOUNT_KEY,
      predicate: ({state}) =>
        (state.variables as {accountId?: string} | undefined)?.accountId === account.id,
    }) > 0;
  const transactionCount = transactions.data?.pages[0]?.total;
  const importCount = imports.data?.filter(
    ({accounts}) => accounts.length > 0 && accounts.every(({id}) => id === account.id),
  ).length;
  const countsImports = imports.state !== 'off';
  const isCounted = transactionCount !== undefined && (!countsImports || importCount !== undefined);
  const transactionFailure = useHeldFailure(transactions);
  const importFailure = useHeldFailure(imports);
  const ref = {connectionId: connection.id, accountId: account.id};

  const remove = async () => {
    if (!isCounted || !isDeleteTyped(typed)) return;
    hiding.giveWay();
    const report = deleting.attempt();
    try {
      await removeBankAccount(ref);
    } catch (error) {
      return report(error);
    }
    notice(
      transactionCount > 0
        ? `${name} deleted with its ${countLabel(transactionCount, 'transaction')}`
        : `${name} deleted`,
      {id: `account-removed-${account.id}`},
    );
    onOpenChange(false);
    onRemoved();
  };
  const hide = async () => {
    deleting.giveWay();
    const report = hiding.attempt();
    try {
      await updateBankAccount({...ref, isHidden: true});
      onOpenChange(false);
    } catch (error) {
      report(error);
    }
  };

  const count = (value: number | undefined) => value?.toLocaleString() ?? '…';
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${name}?`}
      detail="This can't be undone. Imports shared with another account stay for that account. This deletes:"
      confirm='Delete account'
      negative
      busy={isDeleting}
      busyLabel='Deleting…'
      blocked={!isCounted || !isDeleteTyped(typed)}
      whyOff={online || isDeleting ? undefined : offlineReason('delete')}
      failure={deleting.inPlace}
      onConfirm={() => void remove()}
      other={{
        label: 'Hide it instead',
        busyLabel: 'Hiding…',
        busy: isHiding,
        disabled: account.isHidden || !online,
        failure: hiding.inPlace,
        onSelect: () => void hide(),
      }}
    >
      <FactsList
        facts={[
          ['The account', name],
          ['Transactions', count(transactionCount)],
          ...(countsImports ? [['Imports', count(importCount)] satisfies [string, string]] : []),
        ]}
      />
      {transactionFailure && (
        <FailedLoad size='line' title="Couldn't load transactions" failure={transactionFailure} />
      )}
      {countsImports && importFailure && (
        <FailedLoad size='line' title="Couldn't load your imports" failure={importFailure} />
      )}
      <ConfirmDelete
        value={typed}
        busy={isDeleting}
        onValueChange={(next) => {
          setTyped(next);
          deleting.giveWay();
        }}
      />
    </Dialog>
  );
}
