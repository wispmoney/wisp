import {createContext, use, useEffect, useState} from 'react';

export const TOGETHER_FOR_MS = 2000;

export const WaitsForNothing = createContext(false);

let startingTogether: Set<() => void> | undefined;

function endTogether(end: () => void) {
  if (!startingTogether) {
    const ends = new Set<() => void>();
    startingTogether = ends;
    queueMicrotask(() => (startingTogether = undefined));
    window.setTimeout(() => ends.forEach((one) => one()), TOGETHER_FOR_MS);
  }
  const ends = startingTogether;
  ends.add(end);
  return () => ends.delete(end);
}

export function useIsInTime(round: string | null) {
  const waitsForNothing = use(WaitsForNothing);
  const [overdue, setOverdue] = useState<string | null>(null);
  useEffect(() => {
    if (round === null) return;
    const cancel = endTogether(() => setOverdue(round));
    return () => {
      cancel();
      setOverdue(null);
    };
  }, [round]);
  return !waitsForNothing && (round === null || overdue !== round);
}
