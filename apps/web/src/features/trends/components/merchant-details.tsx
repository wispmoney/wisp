import {useEffect, useRef} from 'react';

import {ScrollArea} from '@/components/core/scroll-area';
import {useWide} from '@/components/core/use-wide';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {ScrollArea as SheetScrollArea} from '@/components/ui/scroll-area';
import {MerchantPanel} from '@/features/merchants/components/merchant-panel';
import {useEscape} from '@/hooks/use-escape';
import {useIsMobile} from '@/hooks/use-is-mobile';

type MerchantDetailsProps = {id: string; onClose: () => void};

export function MerchantColumn({id, onClose}: MerchantDetailsProps) {
  const column = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!document.querySelector(':focus')) column.current?.focus({preventScroll: true});
  }, [id]);
  useEscape(onClose);
  return (
    <div
      ref={column}
      tabIndex={-1}
      className='-mt-side-lead -ml-3 flex max-h-side-scroll flex-col outline-none'
    >
      <ScrollArea
        isBesidePage
        label='Merchant details'
        className='min-h-0 flex-1'
        viewportClassName='px-3 pt-side-lead pb-3'
      >
        <MerchantPanel id={id} onClose={onClose} />
      </ScrollArea>
    </div>
  );
}

export function MerchantSheet({id, onClose}: {id: string | undefined; onClose: () => void}) {
  const wide = useWide();
  const phone = useIsMobile();
  if (wide) return null;
  const panel = id && <MerchantPanel id={id} onClose={onClose} />;
  return (
    <ResponsiveDialog
      side
      open={!!id}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResponsiveDialogContent dismiss='own' ownScroll>
        <ResponsiveDialogTitle className='sr-only'>Merchant</ResponsiveDialogTitle>
        {phone ? (
          // Vaul: a drawer's own content takes no touch scrolling.
          <div className='min-h-0 overflow-y-auto overscroll-contain px-6 pt-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]'>
            {panel}
          </div>
        ) : (
          <SheetScrollArea className='min-h-0 flex-1'>
            <div className='p-6'>{panel}</div>
          </SheetScrollArea>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
