import {useMutationState, useQueryClient} from '@tanstack/react-query';
import type {BankAccountJoinRequest, BankConnection} from '@wisp/contracts';
import {useState} from 'react';

import {useIsAccountRemoval} from '@/features/banking/api/use-bank-account-settings';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

import {JOIN_ACCOUNTS_KEY} from '../api/use-join-accounts';

export function useJoinedInto(accountId: string | undefined, connections: BankConnection[]) {
  const isRemoved = useIsAccountRemoval(accountId ?? '', 'success');
  const readAt =
    useQueryClient().getQueryState(bankConnectionsQueryOptions.queryKey)?.dataUpdatedAt ?? 0;
  const sent = useMutationState({
    filters: {mutationKey: JOIN_ACCOUNTS_KEY},
    select: ({mutationId, state}) =>
      state.status === 'error' && !isUnconfirmed(state.error)
        ? []
        : ((state.variables as BankAccountJoinRequest | undefined)?.join ?? []).map((pair) => ({
            ...pair,
            key: `${mutationId} ${pair.importedAccountId}`,
            isReadSince: state.status !== 'pending' && readAt > state.submittedAt,
          })),
  }).flat();
  const accounts = connections.flatMap(({bankAccounts}) => bankAccounts);
  const isListed = (accountId: string) => accounts.some(({id}) => id === accountId);
  const [separate, setSeparate] = useState<string[]>([]);
  const separated = sent.filter(
    ({key, importedAccountId, isReadSince}) =>
      isReadSince && isListed(importedAccountId) && !separate.includes(key),
  );
  if (separated.length > 0) setSeparate([...separate, ...separated.map(({key}) => key)]);
  if (!accountId || isRemoved || isListed(accountId)) return undefined;
  const joined = accounts.find(({joinUndo}) => joinUndo?.importedAccountId === accountId);
  if (joined) return joined.id;
  const answer = [...sent]
    .reverse()
    .find(({key, importedAccountId}) => importedAccountId === accountId && !separate.includes(key));
  if (!answer) return undefined;
  return isListed(answer.syncedAccountId) ? answer.syncedAccountId : null;
}
