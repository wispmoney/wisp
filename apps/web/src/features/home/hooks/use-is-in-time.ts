import {useEffect, useState} from 'react';

const TOGETHER_FOR_MS = 2000;

export function useIsInTime() {
  const [isInTime, setIsInTime] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsInTime(false), TOGETHER_FOR_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return isInTime;
}
