import {useEffect, useRef, useState} from 'react';

/** The rows a long list shows before all are asked for. */
export const TOP_ROWS = 10;

/** Whether a long list shows everything. Showing the rest removes the button, so a keyboard user's focus goes to the first row it added. */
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
