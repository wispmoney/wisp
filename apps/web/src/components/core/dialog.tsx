import {AlertDialog} from '@base-ui/react/alert-dialog';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {Button} from './button';
import {ignoresNotices} from './notice';
import {marksLayerOpen} from './page-marks';
import {ScrollArea} from './scroll-area';

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  detail: ReactNode;
  confirm: string;
  cancel?: string;
  negative?: boolean;
  onConfirm: () => void;
};

export function Dialog({
  open,
  onOpenChange,
  title,
  detail,
  confirm,
  cancel = 'Cancel',
  negative = false,
  onConfirm,
}: DialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={ignoresNotices((next) => onOpenChange(next))}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className='shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0' />
        <AlertDialog.Popup
          ref={marksLayerOpen}
          data-layer='dialog'
          className={cn(
            'fixed z-40 sheet-height grid grid-rows-[minmax(0,1fr)] bg-paper font-text text-ink shadow-float outline-none',
            'inset-x-0 bottom-0 rounded-t-sheet px-edge pt-6 pb-[max(env(safe-area-inset-bottom),--spacing(3))]',
            'wide:inset-x-auto wide:top-1/2 wide:bottom-auto wide:left-1/2 wide:w-dialog wide:-translate-1/2 wide:rounded-popover wide:border wide:border-rule wide:p-6 wide:shadow-lift',
            'transition-[opacity,translate] duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0',
          )}
        >
          <ScrollArea label={title} className='-mx-edge min-h-0 wide:-mx-6'>
            <div className='flex flex-col gap-2 px-edge pb-1 wide:px-6'>
              <AlertDialog.Title className='font-text text-sheet-title text-balance'>
                {title}
              </AlertDialog.Title>
              <AlertDialog.Description className='text-copy text-pretty text-ink-soft'>
                {detail}
              </AlertDialog.Description>
              <div className='mt-4 flex items-center gap-5'>
                <AlertDialog.Close render={<Button variant='text'>{cancel}</Button>} />
                <Button
                  variant={negative ? 'negative' : 'primary'}
                  onClick={() => {
                    onConfirm();
                    onOpenChange(false);
                  }}
                >
                  {confirm}
                </Button>
              </div>
            </div>
          </ScrollArea>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
