import {useEffect, useState} from 'react';

/** `value` once it has stood still for `delayMs`, so typing asks the server once per pause, not once per key. */
export function useDebouncedValue<T>(value: T, delayMs = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timeoutId = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timeoutId);
  }, [value, delayMs]);
  return settled;
}
