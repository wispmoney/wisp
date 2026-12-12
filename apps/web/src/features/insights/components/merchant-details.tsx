import {DetailsRail} from '@/components/shared/details-rail';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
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
  return (
    <ResponsiveDialog
      side
      open={!!id}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResponsiveDialogContent
        dismiss='own'
        className='max-md:max-h-[90dvh] max-md:overflow-hidden md:w-full md:max-w-md md:p-0'
      >
        <ResponsiveDialogTitle className='sr-only'>Merchant</ResponsiveDialogTitle>
        {phone ? (
          // The drawer itself takes no touch scrolling, so its content scrolls in here.
          <div className='min-h-0 overflow-y-auto overscroll-contain px-6 pt-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]'>
            {panel}
          </div>
        ) : (
          <ScrollArea className='min-h-0 flex-1'>
            <div className='p-6'>{panel}</div>
          </ScrollArea>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
