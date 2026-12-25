import {useEffect, useState} from 'react';

const TOGETHER_FOR_MS = 2000;

export function useIsInTime({isNeeded = true} = {}) {
  const [isInTime, setIsInTime] = useState(isNeeded);
  useEffect(() => {
    if (!isNeeded) return;
    const timer = window.setTimeout(() => setIsInTime(false), TOGETHER_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [isNeeded]);
  return isInTime;
}
