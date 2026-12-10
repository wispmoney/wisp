import {type ReactNode, useEffect} from 'react';

/**
 * An open item's details beside the page, from the top of the window to the bottom. Escape closes it unless something
 * inside handled the key first, such as an open menu or dialog.
 */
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
      className='fixed inset-y-0 right-0 z-40 flex w-80 animate-in flex-col border-l bg-card duration-200 slide-in-from-right motion-reduce:animate-none xl:w-104'
    >
      {children}
    </aside>
  );
}
