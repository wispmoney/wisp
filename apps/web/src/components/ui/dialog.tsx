import * as DialogPrimitive from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import * as React from 'react';

import {keepOpenForNotices} from '@/components/core/notice';
import {wasPressedOverLayer} from '@/components/core/page-marks';
import {ScrollArea} from '@/components/ui/scroll-area';
import {cn} from '@/utils/cn';
import {guardsOpenedWith, keepOpenForSecondPress} from '@/utils/double-press';

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({className, ...props}, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'overlay-motion fixed inset-0 z-50 bg-scrim/60 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 dark:bg-scrim/85',
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const keepOpenForLayers = (event: CustomEvent<{originalEvent: Event}>) => {
  keepOpenForNotices(event);
  if (wasPressedOverLayer(event.detail.originalEvent)) event.preventDefault();
};

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    closeButton?: boolean;
    ownScroll?: boolean;
    fullScreenOnPhone?: boolean;
  }
>(
  (
    {
      className,
      children,
      closeButton = true,
      ownScroll = false,
      fullScreenOnPhone = false,
      ...props
    },
    ref,
  ) => (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={guardsOpenedWith(ref)}
        onPointerDownOutside={keepOpenForSecondPress}
        onInteractOutside={keepOpenForLayers}
        onEscapeKeyDown={keepOpenForNotices}
        className={cn(
          'overlay-motion fixed top-[50%] left-[50%] z-50 max-h-[calc(100dvh-(--spacing(8)))] w-[calc(100%-(--spacing(8)))] max-w-lg translate-x-[-50%] translate-y-[-50%] rounded-lg border bg-card text-card-foreground shadow-lg data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          ownScroll ? 'grid gap-4 p-6' : 'flex flex-col overflow-hidden',
          fullScreenOnPhone &&
            'max-md:inset-0 max-md:h-dvh max-md:max-h-none max-md:w-full max-md:max-w-none max-md:translate-0 max-md:rounded-none max-md:border-0',
          className,
        )}
        {...props}
      >
        {ownScroll ? (
          children
        ) : (
          <ScrollArea
            type='auto'
            className={cn(
              'flex min-h-0 flex-auto flex-col [&_[data-radix-scroll-area-viewport]>div]:block!',
              closeButton && '[&>[data-orientation=vertical]]:pt-12',
            )}
          >
            <div className='grid grid-cols-1 gap-4 p-6'>{children}</div>
          </ScrollArea>
        )}
        {closeButton && (
          <DialogPrimitive.Close className='absolute top-1 right-1 flex size-11 items-center justify-center rounded-sm opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground'>
            <X className='h-4 w-4' />
            <span className='sr-only'>Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  ),
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({className, ...props}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn('-mb-1 flex flex-col gap-0.5 text-center sm:text-left', className)}
    {...props}
  />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({className, ...props}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:gap-2', className)}
    {...props}
  />
);
DialogFooter.displayName = 'DialogFooter';

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({className, ...props}, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn('text-section-title', className)} {...props} />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({className, ...props}, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-body-small text-muted-foreground', className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
