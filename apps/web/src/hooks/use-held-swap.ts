import {useEffect, useState} from 'react';

const HOLD_FOR_MS = 200;

export function useHeldSwap<Key extends string>(
  next: Key,
  {scope, ready}: {scope: string; ready: Record<Key, boolean>},
) {
  const [shown, setShown] = useState({key: next, scope});
  const isShown = shown.scope === scope && shown.key === next;
  const isHeld = !isShown && shown.scope === scope && !ready[next] && ready[shown.key];
  if (!isShown && !isHeld) setShown({key: next, scope});
  useEffect(() => {
    if (!isHeld) return;
    const timer = window.setTimeout(() => setShown({key: next, scope}), HOLD_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [isHeld, next, scope]);
  return {key: isHeld ? shown.key : next, isHeld};
}
