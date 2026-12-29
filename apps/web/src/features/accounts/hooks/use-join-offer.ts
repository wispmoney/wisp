import {useQuery} from '@tanstack/react-query';
import type {BankAccountJoinUndo} from '@wisp/contracts';
import {useEffect} from 'react';

import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useNow} from '@/hooks/use-now';

export type JoinOffer = Pick<BankAccountJoinUndo, 'undoId' | 'importedAccountId'> & {until: number};

export function useJoinOffer(undo: BankAccountJoinUndo | null | undefined): JoinOffer | null {
  const now = useNow();
  const {dataUpdatedAt, refetch} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const until = undo ? dataUpdatedAt + undo.undoableForMs : 0;
  const isOver = undo && now >= until;
  useEffect(() => {
    if (isOver) void refetch();
  }, [isOver, now, refetch]);
  if (!undo || !(now < until)) return null;
  return {undoId: undo.undoId, importedAccountId: undo.importedAccountId, until};
}
