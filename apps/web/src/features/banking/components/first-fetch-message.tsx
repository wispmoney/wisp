import type {BankConnection} from '@wisp/contracts';

import {WaitingMessage} from '@/components/shared/waiting-message';
import {listed} from '@/utils/listed';

import {getAutomaticSyncProblem} from '../utils/bank-sync-status';
import {bankNamesOf, isArriving} from '../utils/first-fetch';
import {type MessagePage, OpenAccounts} from './open-accounts';

export function FirstFetchMessage({
  connections,
  page,
}: {
  connections: readonly BankConnection[];
  page: MessagePage;
}) {
  const arriving = bankNamesOf(connections.filter((connection) => isArriving(connection)));
  if (arriving.length > 0)
    return (
      <WaitingMessage
        title={`${listed(arriving)} ${arriving.length > 1 ? 'are' : 'is'} sending your transactions`}
      >
        This page updates as soon as they arrive, usually within a few minutes.
      </WaitingMessage>
    );
  const problem = connections.map(getAutomaticSyncProblem).find(Boolean);
  return (
    <WaitingMessage
      isLate
      title={`No transactions from ${listed(bankNamesOf(connections))} yet`}
      action={page !== 'accounts' && <OpenAccounts page={page} />}
    >
      {problem ?? 'Automatic sync takes longer than usual'}. It retries on its own.
    </WaitingMessage>
  );
}
