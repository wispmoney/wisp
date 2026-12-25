import {useEffect, useRef, useState} from 'react';

export const TOP_ROWS = 10;

export function useShowAll(shown: string) {
  const [opened, setOpened] = useState<readonly string[]>([]);
  const all = opened.includes(shown);
  const list = useRef<HTMLUListElement>(null);
  const focusAdded = useRef(false);
  useEffect(() => {
    if (!all || !focusAdded.current) return;
    focusAdded.current = false;
    list.current?.querySelector<HTMLElement>(`li:nth-child(${TOP_ROWS + 1}) a`)?.focus();
  }, [all]);
  const showAll = (fromKeyboard: boolean) => {
    focusAdded.current = fromKeyboard;
    setOpened([...opened, shown]);
  };
  return {all, showAll, list};
}

export type ShowsAll = ReturnType<typeof useShowAll>;
