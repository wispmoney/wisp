import {useQuery} from '@tanstack/react-query';
import {BANK_TRANSACTION_UNDO_WINDOW_MS, type BankAccountJoinUndo} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import {useNow} from '@/hooks/use-now';

export function useJoinOffer(undo: BankAccountJoinUndo | null | undefined) {
  const now = useNow();
  const [openedAt] = useState(now);
  const [shownId, setShownId] = useState<string>();
  const {dataUpdatedAt, refetch} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const undoId = undo?.undoId;
  const until = undo ? Date.parse(undo.undoableUntil) : 0;
  const seemsOver = now >= until || now >= openedAt + BANK_TRANSACTION_UNDO_WINDOW_MS;
  useEffect(() => {
    if (undoId !== undefined && seemsOver) void refetch();
  }, [undoId, seemsOver, now, refetch]);
  const isOffered =
    undoId !== undefined && (!seemsOver || undoId === shownId || dataUpdatedAt >= until);
  if (isOffered && undoId !== shownId) setShownId(undoId);
  return isOffered ? {undoId, until} : null;
}
