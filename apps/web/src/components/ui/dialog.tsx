import * as DialogPrimitive from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import * as React from 'react';

import {ScrollArea} from '@/components/ui/scroll-area';
import {cn} from '@/utils/cn';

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

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    /** The corner ×, for a dialog with nothing to confirm; one with a Cancel turns it off. */
    closeButton?: boolean;
    /**
     * The content lays itself out and scrolls its own parts. Otherwise all of it scrolls, in the app's own
     * scrollbar, once the window is too short for it.
     */
    ownScroll?: boolean;
    /** On a phone the dialog covers the whole screen, edge to edge. */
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
        ref={ref}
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
              // The bar starts under the corner ×, so grabbing it never closes the dialog.
              closeButton && '[&>[data-orientation=vertical]]:pt-12',
            )}
          >
            {/* One column as wide as the dialog, so a long row is cut short rather than widening it. */}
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

/** The title block: its description 2px under the title, and content 12px below (the dialog's 16px gap less 4px). */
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
