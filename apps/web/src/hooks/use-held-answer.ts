import {useEffect, useState} from 'react';

const HOLD_FOR_MS = 200;

export function useHeldAnswer<Answer extends object>(answer: Answer | undefined, scope: string) {
  const [kept, setKept] = useState<{answer: Answer; scope: string} | null>(null);
  const [isOverdue, setIsOverdue] = useState(false);
  if (answer && (kept?.answer !== answer || kept.scope !== scope)) setKept({answer, scope});
  const isWaiting = answer === undefined;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = window.setTimeout(() => setIsOverdue(true), HOLD_FOR_MS);
    return () => {
      window.clearTimeout(timer);
      setIsOverdue(false);
    };
  }, [isWaiting]);
  return answer ?? (kept?.scope === scope && !isOverdue ? kept.answer : undefined);
}
