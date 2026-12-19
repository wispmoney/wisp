import {useEffect, useState} from 'react';

export function useDebouncedValue<T>(value: T, delayMs = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timeoutId = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timeoutId);
  }, [value, delayMs]);
  return settled;
}
