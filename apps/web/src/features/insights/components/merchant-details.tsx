import {DetailsRail} from '@/components/shared/details-rail';
import {Drawer, DrawerContent, DrawerTitle} from '@/components/ui/drawer';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Sheet, SheetContent, SheetTitle} from '@/components/ui/sheet';
import {MerchantPanel} from '@/features/merchants/components/merchant-panel';
import {useHasRail} from '@/hooks/use-has-rail';
import {useIsMobile} from '@/hooks/use-is-mobile';

/** The address's merchant: beside the page where it has room, else over it. */
export function MerchantDetails({id, onClose}: {id: string | undefined; onClose: () => void}) {
  const hasRail = useHasRail();
  const phone = useIsMobile();
  const panel = id && <MerchantPanel id={id} onClose={onClose} />;
  if (hasRail)
    return (
      panel && (
        <DetailsRail label='Merchant' onClose={onClose}>
          <ScrollArea className='min-h-0 flex-1'>
            <div className='p-4'>{panel}</div>
          </ScrollArea>
        </DetailsRail>
      )
    );
  const onOpenChange = (open: boolean) => {
    if (!open) onClose();
  };
  if (phone)
    return (
      <Drawer open={!!id} onOpenChange={onOpenChange}>
        <DrawerContent aria-describedby={undefined} className='max-h-[90dvh] overflow-hidden'>
          <DrawerTitle className='sr-only'>Merchant</DrawerTitle>
          {/* The drawer itself takes no touch scrolling, so its content scrolls in here. */}
          <div className='min-h-0 overflow-y-auto overscroll-contain px-6 pt-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]'>
            {panel}
          </div>
        </DrawerContent>
      </Drawer>
    );
  return (
    <Sheet open={!!id} onOpenChange={onOpenChange}>
      <SheetContent
        aria-describedby={undefined}
        closeButton={false}
        className='w-full p-0 sm:max-w-md'
      >
        <SheetTitle className='sr-only'>Merchant</SheetTitle>
        <ScrollArea className='min-h-0 flex-1'>
          <div className='p-6'>{panel}</div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
