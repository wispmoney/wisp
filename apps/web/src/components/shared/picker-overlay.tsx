import {type ReactNode, useState} from 'react';

import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {focusSheetNotSearch} from '@/utils/focus-sheet-not-search';

export function PickerOverlay({
  title,
  description,
  trigger,
  children,
}: {
  title: string;
  description: string;
  trigger: (open: boolean) => ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => setOpen(false));

  const body = (
    <div className='flex min-h-0 flex-1 flex-col gap-2 px-3 pb-3 short:flex-none'>
      {children(() => setOpen(false))}
      <p className='text-detail text-ink-quiet'>{description}</p>
    </div>
  );

  if (isMobile)
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger(open)}</DrawerTrigger>
        <PickerSheetContent
          ref={escapeRef}
          onEscapeKeyDown={escapeToTopmost}
          title={title}
          description={description}
          onOpenAutoFocus={focusSheetNotSearch}
        >
          <div className='flex h-[78dvh] min-h-0 flex-col short:overflow-y-auto'>{body}</div>
        </PickerSheetContent>
      </Drawer>
    );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger(open)}</PopoverTrigger>
      <PopoverContent
        ref={escapeRef}
        onEscapeKeyDown={escapeToTopmost}
        align='start'
        aria-label={title}
        onOpenAutoFocus={focusSheetNotSearch}
        className='flex h-96 w-(--radix-popover-trigger-width) min-w-80 flex-col p-0 short:overflow-y-auto'
      >
        {body}
      </PopoverContent>
    </Popover>
  );
}
