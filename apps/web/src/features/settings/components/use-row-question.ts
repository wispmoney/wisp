import {type MouseEvent, type RefObject, useRef, useState} from 'react';

import {canTakeFocusBack} from '@/utils/is-shown';

export function useRowQuestion<Asked>(whenEmpty?: RefObject<HTMLElement | null>) {
  const list = useRef<HTMLUListElement>(null);
  const opener = useRef<{element: HTMLElement; nth: number}>(null);
  const [asked, setAsked] = useState<Asked>();
  const [open, setOpen] = useState(false);

  const ask = (event: MouseEvent<HTMLButtonElement>, next: Asked, nth = 0) => {
    opener.current = {element: event.currentTarget, nth};
    setAsked(() => next);
    setOpen(true);
  };
  const returnTo = () => {
    if (canTakeFocusBack(opener.current?.element)) return opener.current.element;
    const rows = [...(list.current?.querySelectorAll('button') ?? [])];
    return rows[Math.min(opener.current?.nth ?? 0, rows.length - 1)] ?? whenEmpty?.current ?? null;
  };
  return {list, asked, ask, dialog: {open, onClose: () => setOpen(false), returnTo}};
}
