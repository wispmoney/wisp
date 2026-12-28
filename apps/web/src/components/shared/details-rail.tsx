import {type ReactNode, useEffect, useRef} from 'react';

import {useEscape} from '@/hooks/use-escape';

export function DetailsRail({
  label,
  onClose,
  focusOnOpen = false,
  children,
}: {
  label: string;
  onClose: () => void;
  focusOnOpen?: boolean;
  children: ReactNode;
}) {
  useEscape(onClose);
  const rail = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusOnOpen) rail.current!.focus({preventScroll: true});
  }, [focusOnOpen]);
  return (
    <aside
      ref={rail}
      tabIndex={focusOnOpen ? -1 : undefined}
      aria-label={label}
      data-side-sheet=''
      data-state='open'
      data-details-rail=''
      className='fixed inset-y-2 right-2 z-40 flex w-80 animate-in flex-col overflow-hidden rounded-lg border ground-card focus-ring duration-200 ease-out focus-inside slide-in-from-right motion-reduce:animate-none wide:mt-chrome xl:w-104'
    >
      {children}
    </aside>
  );
}
