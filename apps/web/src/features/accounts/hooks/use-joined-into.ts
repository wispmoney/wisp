import {useMutationState} from '@tanstack/react-query';
import type {BankAccountJoinRequest, BankConnection} from '@wisp/contracts';

import {useIsAccountRemoval} from '@/features/banking/api/use-bank-account-settings';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

import {JOIN_ACCOUNTS_KEY} from '../api/use-join-accounts';
import {type JoinToUndo, UNDO_JOIN_KEY} from '../api/use-undo-join';

export function useJoinedInto(accountId: string | undefined, connections: BankConnection[]) {
  const isRemoved = useIsAccountRemoval(accountId ?? '', 'success');
  const sent = useMutationState({
    filters: {mutationKey: JOIN_ACCOUNTS_KEY},
    select: ({state}) =>
      state.status === 'error' && !isUnconfirmed(state.error)
        ? []
        : ((state.variables as BankAccountJoinRequest | undefined)?.join ?? []),
  });
  const undone = useMutationState({
    filters: {mutationKey: UNDO_JOIN_KEY, status: 'success'},
    select: ({state}) => (state.variables as JoinToUndo | undefined)?.importedAccountId,
  });
  const accounts = connections.flatMap(({bankAccounts}) => bankAccounts);
  if (!accountId || isRemoved || accounts.some(({id}) => id === accountId)) return undefined;
  const joined = accounts.find(({joinUndo}) => joinUndo?.importedAccountId === accountId);
  if (joined) return joined.id;
  const answer = sent
    .flat()
    .reverse()
    .find(({importedAccountId}) => importedAccountId === accountId);
  if (!answer || undone.includes(accountId)) return undefined;
  return accounts.some(({id}) => id === answer.syncedAccountId) ? answer.syncedAccountId : null;
}
