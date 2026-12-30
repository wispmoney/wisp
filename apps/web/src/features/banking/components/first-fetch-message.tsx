import type {BankConnection} from '@wisp/contracts';

import {usePageWait} from '@/components/shared/page-status';
import {WaitingMessage} from '@/components/shared/waiting-message';
import {listed} from '@/utils/listed';

import {getAutomaticSyncProblem} from '../utils/bank-sync-status';
import {bankNamesOf, isArriving} from '../utils/first-fetch';
import {type MessagePage, OpenAccounts} from './open-accounts';

const lateTitle = (connections: readonly BankConnection[]) =>
  `No transactions from ${listed(bankNamesOf(connections))} yet`;

export function SaysFirstFetchLate({connections}: {connections: readonly BankConnection[]}) {
  usePageWait(lateTitle(connections));
  return null;
}

export function FirstFetchMessage({
  connections,
  now,
  page,
}: {
  connections: readonly BankConnection[];
  now: number;
  page: MessagePage;
}) {
  const arriving = bankNamesOf(connections.filter((connection) => isArriving(connection, now)));
  if (arriving.length > 0)
    return (
      <WaitingMessage
        title={`${listed(arriving)} ${arriving.length > 1 ? 'are' : 'is'} sending your transactions`}
      >
        This page updates as soon as they arrive, usually within a few minutes.
      </WaitingMessage>
    );
  const problem = connections.map((one) => getAutomaticSyncProblem(one, now)).find(Boolean);
  return (
    <WaitingMessage
      isLate
      title={lateTitle(connections)}
      action={page !== 'accounts' && <OpenAccounts />}
    >
      {problem ?? 'It takes longer than usual'}. Wisp tries again on its own.
    </WaitingMessage>
  );
}
