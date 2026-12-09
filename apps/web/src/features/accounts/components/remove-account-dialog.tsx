import {useIsMutating} from '@tanstack/react-query';
import type {BankAccount, BankConnection} from '@wisp/contracts';
import {useState} from 'react';
import {toast} from 'sonner';

import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {accountName} from '@/features/banking/utils/bank-account-name';
import {plural} from '@/features/file-import/utils/import-format';
import {wasToasted} from '@/utils/api';

import {REMOVE_BANK_ACCOUNT_KEY, useRemoveBankAccount} from '../api/use-bank-account-settings';

/**
 * What removing an imported-files account deletes, once its transactions are counted: `imports` is null while the
 * import list is unknown or off.
 */
export type RemovalCounts = {transactions: number; imports: number | null} | null;

export function RemoveAccountDialog({
  open,
  onOpenChange,
  ...props
}: RemoveStepProps & {open: boolean; onOpenChange: (open: boolean) => void}) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent dismiss='cancel' className='md:w-120'>
        <RemoveStep key={String(open)} {...props} onClose={() => onOpenChange(false)} />
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

type RemoveStepProps = {
  /** The account is gone: its panel closes. */
  onRemoved: () => void;
  account: BankAccount;
  connection: BankConnection;
  counts: RemovalCounts;
  onHideInstead: () => Promise<boolean>;
  isHiding: boolean;
};

function RemoveStep({
  account,
  connection,
  counts,
  onHideInstead,
  isHiding,
  onRemoved,
  onClose,
}: RemoveStepProps & {onClose: () => void}) {
  const name = accountName(account);
  const [failure, setFailure] = useState<'remove' | 'hide' | null>(null);
  const {removeBankAccount, isPending: isRemoving} = useRemoveBankAccount();
  // A removal started before the dialog was closed and reopened is still this account's.
  const isPending =
    useIsMutating({
      mutationKey: REMOVE_BANK_ACCOUNT_KEY,
      predicate: ({state}) =>
        (state.variables as {accountId?: string} | undefined)?.accountId === account.id,
    }) > 0 || isRemoving;

  const remove = async () => {
    if (isPending || !counts) return;
    setFailure(null);
    try {
      await removeBankAccount({connectionId: connection.id, accountId: account.id});
    } catch (error) {
      if (!wasToasted(error)) setFailure('remove');
      return;
    }
    toast.success(
      counts.transactions > 0
        ? `${name} removed with its ${plural(counts.transactions, 'transaction')}`
        : `${name} removed`,
      {id: `account-removed-${account.id}`},
    );
    onClose();
    onRemoved();
  };

  const hideInstead = async () => {
    setFailure(null);
    if (await onHideInstead()) setFailure('hide');
  };

  const facts = [
    {label: 'The account', value: name},
    {
      label: 'Transactions',
      value: counts ? counts.transactions.toLocaleString() : '…',
    },
    counts?.imports !== null && {
      label: 'Imports',
      value: counts ? counts.imports.toLocaleString() : '…',
    },
  ].filter((fact) => !!fact);

  return (
    <>
      <ResponsiveDialogHeader className='text-start'>
        <ResponsiveDialogTitle className='wrap-break-word'>Remove {name}?</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>This permanently deletes:</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className='grid grid-cols-1 gap-3'>
        <dl
          className='divide-y overflow-hidden rounded-md border'
          data-testid='remove-account-summary'
        >
          {facts.map((fact) => (
            <div key={fact.label} className='flex items-baseline justify-between gap-4 px-3 py-2'>
              <dt className='text-body-small text-muted-foreground'>{fact.label}</dt>
              <dd className='min-w-0 text-right numeric text-body font-medium wrap-break-word'>
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
        <p className='text-body-small text-muted-foreground'>
          Imports shared with another account stay for that account. This can&apos;t be undone.
        </p>
        {failure && (
          <FailureAlert>
            {`Couldn't ${failure === 'remove' ? 'remove' : 'hide'} ${name}. Try again in a moment.`}
          </FailureAlert>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter className='gap-2 md:items-center'>
        <Button
          variant='destructive'
          disabled={isPending || isHiding || !counts}
          onClick={() => void remove()}
          className='md:order-3'
        >
          {isPending ? <PendingLabel>Removing…</PendingLabel> : 'Remove account'}
        </Button>
        <Button variant='outline' type='button' onClick={onClose} className='md:order-2'>
          Cancel
        </Button>
        <Button
          variant='ghost'
          type='button'
          disabled={isPending || isHiding || account.isHidden}
          onClick={() => void hideInstead()}
          className='md:order-1 md:mr-auto'
        >
          {isHiding ? <PendingLabel>Hiding…</PendingLabel> : 'Hide it instead'}
        </Button>
      </ResponsiveDialogFooter>
    </>
  );
}
