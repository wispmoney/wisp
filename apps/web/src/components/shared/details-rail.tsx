import {type ReactNode, useEffect} from 'react';

/**
 * An open item's details in a card of its own beside the content card, which narrows for it (`SidebarInset`). Escape
 * closes it unless something inside handled the key first, such as an open menu or dialog.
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
      data-details-rail=''
      className='fixed inset-y-2 right-2 z-40 flex w-80 animate-in flex-col overflow-hidden rounded-lg border bg-card duration-200 ease-out slide-in-from-right motion-reduce:animate-none xl:w-104'
    >
      {children}
    </aside>
  );
}
