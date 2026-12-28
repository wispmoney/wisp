import type {BankAccountJoinUndo} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {undoDeadline} from '@/features/banking/api/undo-reference';

const deadlines = new Map<string, number>();

function deadlineOf({undoId, undoableUntil}: BankAccountJoinUndo) {
  const known = deadlines.get(undoId) ?? undoDeadline(undoableUntil);
  deadlines.set(undoId, known);
  return known;
}

export function useJoinOffer(undo: BankAccountJoinUndo | null | undefined) {
  const [endedId, setEndedId] = useState<string>();
  const undoId = undo?.undoId;
  const deadline = undo ? deadlineOf(undo) : null;
  useEffect(() => {
    if (undoId === undefined || deadline === null) return;
    const endIfOver = () => {
      if (Date.now() >= deadline) setEndedId(undoId);
    };
    const timer = window.setTimeout(endIfOver, Math.max(0, deadline - Date.now()));
    // Browsers: a sleeping page's timers run late.
    document.addEventListener('visibilitychange', endIfOver);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', endIfOver);
    };
  }, [undoId, deadline]);
  return undoId === undefined || deadline === null || undoId === endedId
    ? null
    : {undoId, deadline};
}
