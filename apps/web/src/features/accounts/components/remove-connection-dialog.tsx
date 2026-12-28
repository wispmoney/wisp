import {useIsMutating} from '@tanstack/react-query';
import type {BankConnection, BankConnectionRemoveRequest} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {notice} from '@/components/core/notice';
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
import {
  DELETE_BANK_CONNECTION_KEY,
  useDeleteBankConnection,
} from '@/features/banking/api/use-delete-bank-connection';
import {useBankConnectionRefreshState} from '@/features/banking/api/use-refresh-bank-connection';
import {isSyncInProgress} from '@/features/banking/utils/bank-sync-status';
import {useFailureReport} from '@/hooks/use-failure-report';
import {cn} from '@/utils/cn';

import {connectionName} from '../utils/account-labels';
import {isDestructive, offersKeeping, removalVerb} from '../utils/connection-removal';

const TRY_AGAIN = 'Try again in a moment.';
const KEEPING = {
  confirm: 'Remove connection',
  pending: 'Removing…',
  done: 'Bank connection removed',
  failed: "Couldn't remove the bank connection",
};
const DELETING = {
  confirm: 'Delete everything',
  pending: 'Deleting…',
  done: 'Bank connection deleted',
  failed: "Couldn't delete the bank connection",
};
const failedIn = ({failed}: typeof KEEPING) => `${failed}. ${TRY_AGAIN}`;

export const SYNC_IN_PROGRESS_REMOVAL =
  'Bank sync is in progress. Wait for it to finish before removing this connection.';

export function RemoveConnectionDialog({
  connection,
  open,
  onOpenChange,
  onRemoved,
}: {
  connection: BankConnection;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemoved: (removal: {kept: boolean}) => void;
}) {
  const failure = useFailureReport([failedIn(KEEPING), failedIn(DELETING)], {
    toastId: `bank-connection-remove-failed-${connection.id}`,
  });
  const {trackOpen} = failure;
  useEffect(() => trackOpen(open), [open, trackOpen]);
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent dismiss='cancel' className='md:w-120'>
        <div inert={!open} className='contents'>
          <RemoveStep
            key={String(open)}
            connection={connection}
            failure={failure}
            onCancel={() => onOpenChange(false)}
            onRemoved={onRemoved}
          />
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function RemoveStep({
  connection,
  failure,
  onCancel,
  onRemoved,
}: {
  connection: BankConnection;
  failure: ReturnType<typeof useFailureReport>;
  onCancel: () => void;
  onRemoved: (removal: {kept: boolean}) => void;
}) {
  const [keepAccounts, setKeepAccounts] = useState(true);
  const {deleteBankConnection, isPending: isDeleting} = useDeleteBankConnection();
  const isPending =
    useIsMutating({
      mutationKey: DELETE_BANK_CONNECTION_KEY,
      predicate: ({state}) =>
        (state.variables as {connectionId?: string} | undefined)?.connectionId === connection.id,
    }) > 0 || isDeleting;
  const {isPending: isRefreshing} = useBankConnectionRefreshState(connection.id);
  const destructive = isDestructive(connection);
  const accountCount = connection.bankAccounts.length;
  const accountsPhrase =
    accountCount === 1 ? 'account and its' : `${accountCount} accounts and their`;
  const choosing = offersKeeping(connection);
  const keeping = choosing && keepAccounts;
  const confirmingDelete = destructive && !keeping;
  const words = keeping || accountCount === 0 ? KEEPING : DELETING;
  const blocked = isRefreshing || isSyncInProgress(connection);
  const canConfirm = !isPending && !blocked;
  const description = () => {
    if (choosing) return "The bank's access ends. Choose what happens to its accounts.";
    if (accountCount > 0)
      return `This deletes the connection and the ${accountsPhrase} transactions. This can't be undone.`;
    return 'This removes the connection. It has no accounts.';
  };
  const removal = (): BankConnectionRemoveRequest => {
    if (keeping) return {keepAccounts: true};
    if (confirmingDelete) return {confirmation: 'DELETE'};
    return {};
  };

  const remove = async () => {
    if (!canConfirm) return;
    const reportFailure = failure.attempt(failedIn(words));
    try {
      await deleteBankConnection(connection.id, removal());
      notice(words.done, {id: `bank-connection-removed-${connection.id}`});
      onRemoved({kept: keeping});
    } catch (error) {
      reportFailure(error, {away: {title: words.failed, description: TRY_AGAIN}});
    }
  };

  const choices = [
    {
      keep: true,
      title: 'Keep accounts and history',
      detail: `Syncing stops. Your ${accountsPhrase} transactions stay, and you can add statement files.`,
    },
    {
      keep: false,
      title: DELETING.confirm,
      detail: `Deletes the ${accountsPhrase} transactions. This can't be undone.`,
    },
  ];

  return (
    <>
      <ResponsiveDialogHeader className='text-start'>
        <ResponsiveDialogTitle>
          {removalVerb(connection)} {connectionName(connection)}?
        </ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{description()}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <form
        className='grid grid-cols-1 gap-4'
        onSubmit={(event) => {
          event.preventDefault();
          void remove();
        }}
      >
        {(choosing || failure.failed || (blocked && !isPending)) && (
          <ResponsiveDialogBody className='grid grid-cols-1 items-start gap-4'>
            {choosing && (
              <fieldset className='grid min-w-0 gap-2' disabled={isPending}>
                <legend className='sr-only'>What happens to the accounts</legend>
                <div className='divide-y overflow-hidden rounded-md border'>
                  {choices.map((choice) => {
                    const checked = keepAccounts === choice.keep;
                    return (
                      <label
                        key={choice.title}
                        className={cn(
                          'grid min-h-15 grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-3 py-3 hover:wash-hover has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring',
                          checked && 'wash-selection hover:wash-selection-hover',
                        )}
                      >
                        <input
                          type='radio'
                          name={`remove-bank-choice-${connection.id}`}
                          checked={checked}
                          onChange={() => setKeepAccounts(choice.keep)}
                          className='sr-only'
                        />
                        <span
                          aria-hidden='true'
                          className={cn(
                            'mt-0.5 grid size-4 place-items-center rounded-full border border-muted-foreground',
                            checked && 'border-primary',
                          )}
                        >
                          {checked && <span className='size-2 rounded-full bg-primary' />}
                        </span>
                        <span className='min-w-0'>
                          <span className='block text-body font-medium'>{choice.title}</span>
                          <span className='block text-body-small text-muted-foreground'>
                            {choice.detail}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
            {failure.failed && <FailureAlert>{failure.inPlace.text!}</FailureAlert>}
            {blocked && !isPending && (
              <p role='status' className='text-body-small text-muted-foreground'>
                {SYNC_IN_PROGRESS_REMOVAL}
              </p>
            )}
          </ResponsiveDialogBody>
        )}
        <ResponsiveDialogFooter className='gap-2'>
          <Button
            type='submit'
            variant='destructive'
            disabled={!canConfirm}
            data-testid={`remove-bank-confirm-${connection.id}`}
            className='md:order-2'
          >
            {isPending ? <PendingLabel>{words.pending}</PendingLabel> : words.confirm}
          </Button>
          <Button variant='outline' type='button' onClick={onCancel} className='md:order-1'>
            Cancel
          </Button>
        </ResponsiveDialogFooter>
      </form>
    </>
  );
}
