import {useEffect, useRef, useState} from 'react';

/** Copies a value: `copied` for two seconds after it lands, `failed` when the clipboard refuses. */
export function useCopy(value: string) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
      // Confirm briefly, then return to the action so it never looks stuck.
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
    }
  };

  return {copy, copied, failed};
}
