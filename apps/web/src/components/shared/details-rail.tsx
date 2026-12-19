import {type ReactNode, useEffect} from 'react';

export function DetailsRail({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <aside
      aria-label={label}
      // Toasts move clear of it (index.css).
      data-side-sheet=''
      data-state='open'
      data-details-rail=''
      className='fixed inset-y-2 right-2 z-40 flex w-80 animate-in flex-col overflow-hidden rounded-lg border bg-card duration-200 ease-out slide-in-from-right motion-reduce:animate-none wide:mt-chrome xl:w-104'
    >
      {children}
    </aside>
  );
}
