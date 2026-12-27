import type {BankConnection} from '@wisp/contracts';

import {WaitingMessage} from '@/components/shared/waiting-message';
import {listed} from '@/utils/listed';

import {getAutomaticSyncProblem} from '../utils/bank-sync-status';
import {isArriving} from '../utils/first-fetch';

const namesOf = (connections: readonly BankConnection[]) => [
  ...new Set(connections.map(({aspspName}) => aspspName.trim())),
];

export function FirstFetchMessage({connections}: {connections: readonly BankConnection[]}) {
  const arriving = namesOf(connections.filter((connection) => isArriving(connection)));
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
    <WaitingMessage isLate title={`No transactions from ${listed(namesOf(connections))} yet`}>
      {problem ?? 'Automatic sync takes longer than usual'}. It retries on its own.
    </WaitingMessage>
  );
}
