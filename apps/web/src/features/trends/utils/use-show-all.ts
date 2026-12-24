import {useEffect, useRef, useState} from 'react';

export const TOP_ROWS = 10;

export function useShowAll() {
  const [all, setAll] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const focusAdded = useRef(false);
  useEffect(() => {
    if (!all || !focusAdded.current) return;
    focusAdded.current = false;
    listRef.current?.querySelector<HTMLElement>(`li:nth-child(${TOP_ROWS + 1}) a`)?.focus();
  }, [all]);
  const showAll = (fromKeyboard: boolean) => {
    focusAdded.current = fromKeyboard;
    setAll(true);
  };
  return {all, showAll, listRef};
}
