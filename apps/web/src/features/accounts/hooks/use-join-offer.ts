import {useQuery} from '@tanstack/react-query';
import type {BankAccountJoinUndo} from '@wisp/contracts';
import {useEffect} from 'react';

import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useNow} from '@/hooks/use-now';

export type JoinOffer = Pick<BankAccountJoinUndo, 'undoId' | 'importedAccountId'> & {until: number};

export function useJoinOffer(undo: BankAccountJoinUndo | null | undefined): JoinOffer | null {
  const until = undo ? Date.parse(undo.undoableUntil) : undefined;
  const now = useNow(until);
  const {refetch} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const isOver = until !== undefined && now >= until;
  useEffect(() => {
    if (isOver) void refetch();
  }, [isOver, now, refetch]);
  if (!undo || until === undefined || isOver) return null;
  return {undoId: undo.undoId, importedAccountId: undo.importedAccountId, until};
}
