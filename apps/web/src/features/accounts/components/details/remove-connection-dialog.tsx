import type {BankConnection, BankConnectionRemoveRequest} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {ChoiceRows} from '@/components/core/choice-rows';
import {Dialog} from '@/components/core/dialog';
import {FailedLoad} from '@/components/core/failed-load';
import {notice} from '@/components/core/notice';
import {useBankRemoval} from '@/features/banking/api/running-bank-removal';
import {
  bankConnectionsQueryOptions,
  useGetAllBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {useBankConnectionRefreshState} from '@/features/banking/api/use-refresh-bank-connection';
import {isSyncInProgress} from '@/features/banking/utils/bank-sync-status';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureReport} from '@/hooks/use-failure-report';
import {useFreshAnswer} from '@/hooks/use-fresh-answer';
import {formatCount} from '@/utils/count';
import {offlineReason} from '@/utils/offline-reason';

import {useDeleteBankConnection} from '../../api/use-delete-bank-connection';
import {connectionName} from '../../utils/account-labels';
import {offersKeeping, removalVerb} from '../../utils/connection-removal';
import {isDeleteTyped} from '../../utils/delete-word';
import {ConfirmDelete} from './confirm-delete';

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
const SYNC_IN_PROGRESS =
  'Bank sync is in progress. Wait for it to finish before removing this connection.';

type Choice = 'keep' | 'delete';

export function RemoveConnectionDialog({
  connection,
  open,
  onOpenChange,
}: {
  connection: BankConnection;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const online = useIsOnline();
  const [choice, setChoice] = useState<Choice>('keep');
  const [typed, setTyped] = useState('');
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setChoice('keep');
      setTyped('');
    }
  }
  const failure = useFailureReport([failedIn(KEEPING), failedIn(DELETING)], {
    toastId: `bank-connection-remove-failed-${connection.id}`,
  });
  const {trackOpen} = failure;
  useEffect(() => trackOpen(open), [open, trackOpen]);
  const {deleteBankConnection} = useDeleteBankConnection();
  const running = useBankRemoval(connection.id, 'pending');
  const removed = useBankRemoval(connection.id, 'success');
  const {isPending: isRefreshing} = useBankConnectionRefreshState(connection.id);
  const isRunning = running !== undefined;
  const chooses = offersKeeping(connection);
  const keeps = chooses && (running ? running.keepAccounts === true : choice === 'keep');
  const words = keeps ? KEEPING : DELETING;
  const syncs = !isRunning && (isRefreshing || isSyncInProgress(connection));
  const {bankConnections, ...read} = useGetAllBankConnections();
  const {answer, failure: countFailure} = useFreshAnswer(
    {...read, data: bankConnections},
    {
      queryKey: bankConnectionsQueryOptions.queryKey,
      open,
      sending: isRunning || removed !== undefined,
    },
  );
  const count = answer?.find(({id}) => id === connection.id)?.bankAccounts.length;
  const accounts =
    count === 1
      ? 'account and its'
      : `${count === undefined ? '…' : formatCount(count)} accounts and their`;

  const remove = async () => {
    const report = failure.attempt(failedIn(words));
    const removal: BankConnectionRemoveRequest = keeps
      ? {keepAccounts: true}
      : {confirmation: 'DELETE'};
    try {
      await deleteBankConnection(connection.id, removal);
      notice(words.done, {id: `bank-connection-removed-${connection.id}`});
      onOpenChange(false);
    } catch (error) {
      report(error, {away: {title: words.failed, description: TRY_AGAIN}});
    }
  };

  return (
    <Dialog
      open={open && !removed}
      onOpenChange={onOpenChange}
      title={`${removalVerb(connection)} ${connectionName(connection)}?`}
      detail={
        chooses
          ? "The bank's access ends. Choose what happens to its accounts."
          : `This deletes the connection and the ${accounts} transactions. This can't be undone.`
      }
      note={syncs ? <span role='status'>{SYNC_IN_PROGRESS}</span> : undefined}
      confirm={words.confirm}
      negative={!keeps}
      busy={isRunning}
      busyLabel={words.pending}
      blocked={count === undefined || syncs || !(keeps || isDeleteTyped(typed))}
      whyOff={online || isRunning ? undefined : offlineReason('delete')}
      failure={failure.inPlace}
      onConfirm={() => void remove()}
    >
      {chooses && (
        <ChoiceRows<Choice>
          label='What happens to the accounts'
          value={keeps ? 'keep' : 'delete'}
          busy={isRunning}
          onValueChange={(next) => {
            setChoice(next);
            failure.giveWay();
          }}
          rows={[
            {
              value: 'keep',
              title: 'Keep accounts and history',
              detail: `Syncing stops. Your ${accounts} transactions stay, and you can add statements.`,
            },
            {
              value: 'delete',
              title: DELETING.confirm,
              detail: `Deletes the ${accounts} transactions. This can't be undone.`,
            },
          ]}
        />
      )}
      {countFailure && (
        <FailedLoad size='line' title="Couldn't load your accounts" failure={countFailure} />
      )}
      {!keeps && (
        <ConfirmDelete
          value={typed}
          busy={isRunning}
          onValueChange={(next) => {
            setTyped(next);
            failure.giveWay();
          }}
        />
      )}
    </Dialog>
  );
}
