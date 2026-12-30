import {type ReactNode, useState} from 'react';

import {cn} from '@/utils/cn';

type UnfoldProps = {open: boolean; id?: string; children: ReactNode};

const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Unfold({open, id, children}: UnfoldProps) {
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);
  if (!open && kept && isStill()) setKept(false);
  return (
    <div
      id={id}
      inert={!open || undefined}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && !open) setKept(false);
      }}
      className={cn(
        'grid grid-cols-1 transition-[grid-template-rows] duration-enter ease-settle motion-reduce:transition-none',
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
      )}
    >
      <div className='-mx-3 min-h-0 overflow-clip px-3'>{(open || kept) && children}</div>
    </div>
  );
}
