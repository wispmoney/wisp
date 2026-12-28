import {useEffect, useState} from 'react';

export function useIsOverdue(wait: string | null, afterMs: number) {
  const [overdue, setOverdue] = useState<string | null>(null);
  useEffect(() => {
    if (wait === null) return;
    const timer = window.setTimeout(() => setOverdue(wait), afterMs);
    return () => {
      window.clearTimeout(timer);
      setOverdue(null);
    };
  }, [wait, afterMs]);
  return wait !== null && overdue === wait;
}
