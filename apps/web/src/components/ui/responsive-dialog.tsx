import {X} from 'lucide-react';
import * as React from 'react';

import {Button} from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';
import {SheetContent} from '@/components/ui/sheet';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';

interface BaseProps {
  children: React.ReactNode;
}

interface RootResponsiveDialogProps extends BaseProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: boolean;
}

interface ResponsiveDialogProps extends BaseProps {
  className?: string;
  asChild?: true;
  'aria-label'?: string;
  'data-testid'?: string;
}

const ResponsiveDialogContext = React.createContext<{
  isDesktop: boolean;
  side: boolean;
  close: () => void;
}>({
  isDesktop: false,
  side: false,
  close: () => {},
});

const useResponsiveDialogContext = () => {
  const context = React.useContext(ResponsiveDialogContext);
  if (!context) {
    throw new Error(
      'ResponsiveDialog components cannot be rendered outside the ResponsiveDialog Context',
    );
  }
  return context;
};

const ResponsiveDialog = ({
  children,
  open: openProp,
  onOpenChange,
  side = false,
}: RootResponsiveDialogProps) => {
  const isDesktop = !useIsMobile();
  const ResponsiveDialog = isDesktop ? Dialog : Drawer;
  // Without an `open` from the caller, an open dialog closes when it swaps between dialog and drawer.
  const form = isDesktop ? 'desktop' : 'mobile';
  const [openOn, setOpenOn] = React.useState<'desktop' | 'mobile' | null>(null);
  if (openOn !== null && openOn !== form) setOpenOn(null);
  const open = openProp ?? openOn === form;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenOn(next ? form : null);
    onOpenChange?.(next);
  };

  return (
    <ResponsiveDialogContext.Provider value={{isDesktop, side, close: () => setOpen(false)}}>
      <ResponsiveDialog open={open} onOpenChange={setOpen} {...(!isDesktop && {autoFocus: true})}>
        {children}
      </ResponsiveDialog>
    </ResponsiveDialogContext.Provider>
  );
};

const ResponsiveDialogTrigger = ({className, children, ...props}: ResponsiveDialogProps) => {
  const {isDesktop} = useResponsiveDialogContext();
  const ResponsiveDialogTrigger = isDesktop ? DialogTrigger : DrawerTrigger;

  return (
    <ResponsiveDialogTrigger className={className} {...props}>
      {children}
    </ResponsiveDialogTrigger>
  );
};

const ResponsiveDialogClose = ({className, children, ...props}: ResponsiveDialogProps) => {
  const {isDesktop} = useResponsiveDialogContext();
  const ResponsiveDialogClose = isDesktop ? DialogClose : DrawerClose;

  return (
    <ResponsiveDialogClose className={className} {...props}>
      {children}
    </ResponsiveDialogClose>
  );
};

const ResponsiveDialogCornerClose = ({label, className}: {label: string; className?: string}) => (
  <ResponsiveDialogClose asChild>
    <Button
      variant='overlayClose'
      size='cornerSheet'
      aria-label={label}
      className={cn('absolute top-3 right-3 z-20', className)}
    >
      <X aria-hidden='true' />
    </Button>
  </ResponsiveDialogClose>
);

/** A toast's action (such as Undo) answers what happened in the dialog; it is not a click outside it. */
const keepOpenForToasts = (event: {target: EventTarget | null; preventDefault: () => void}) => {
  if (event.target instanceof Element && event.target.closest('[data-sonner-toaster]'))
    event.preventDefault();
};

/**
 * How a dialog closes besides Escape, a click outside and a swipe down. `cancel`: it asks to confirm something, and
 * its Cancel beside the confirm button is the only way out. `close`: nothing to confirm (a pick list, details, help),
 * so a corner × labelled Close. `own`: the content draws its own corner ×.
 */
type Dismiss = 'cancel' | 'close' | 'own';

const CornerCloseContext = React.createContext(false);

const CONTENT = {drawer: DrawerContent, sheet: SheetContent, dialog: DialogContent};

function contentKind(isDesktop: boolean, side: boolean): keyof typeof CONTENT {
  if (!isDesktop) return 'drawer';
  if (side) return 'sheet';
  return 'dialog';
}

const ResponsiveDialogContent = ({
  className,
  children,
  dismiss,
  ownScroll,
  ...props
}: ResponsiveDialogProps & {
  dismiss: Dismiss;
  /** The content scrolls its own parts; a side sheet or its drawer then also leaves the padding to it. */
  ownScroll?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  onCloseAutoFocus?: (event: Event) => void;
  /** Replaces focusing the first control on open; call `preventDefault` and focus something else. */
  onOpenAutoFocus?: (event: Event) => void;
}) => {
  const {isDesktop, side, close} = useResponsiveDialogContext();
  const ResponsiveDialogContent = CONTENT[contentKind(isDesktop, side)];
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(close);

  return (
    <ResponsiveDialogContent
      ref={escapeRef}
      className={cn(
        side &&
          ownScroll &&
          (isDesktop ? 'w-full max-w-lg gap-0 p-0' : 'max-h-[90dvh] overflow-hidden'),
        className,
      )}
      onInteractOutside={keepOpenForToasts}
      onEscapeKeyDown={escapeToTopmost}
      // Toasts move clear of a side sheet (index.css).
      data-side-sheet={isDesktop && side ? '' : undefined}
      {...(isDesktop && {closeButton: dismiss === 'close'})}
      {...(isDesktop && !side && {ownScroll})}
      {...props}
    >
      {/*
       * A phone sheet has no × of its own. This one sits level with the title under the drag handle and stays in
       * reach when a short screen scrolls the sheet.
       */}
      {!isDesktop && dismiss === 'close' && (
        <div className='sticky top-0 z-20 h-0 w-full shrink-0'>
          <ResponsiveDialogCornerClose label='Close' className='top-1.5' />
        </div>
      )}
      <CornerCloseContext.Provider value={dismiss === 'close'}>
        {children}
      </CornerCloseContext.Provider>
    </ResponsiveDialogContent>
  );
};

const ResponsiveDialogDescription = ({className, children, ...props}: ResponsiveDialogProps) => {
  const {isDesktop} = useResponsiveDialogContext();
  const ResponsiveDialogDescription = isDesktop ? DialogDescription : DrawerDescription;

  return (
    <ResponsiveDialogDescription className={className} {...props}>
      {children}
    </ResponsiveDialogDescription>
  );
};

const ResponsiveDialogHeader = ({className, children, ...props}: ResponsiveDialogProps) => {
  const {isDesktop} = useResponsiveDialogContext();
  const cornerClose = React.useContext(CornerCloseContext);
  const ResponsiveDialogHeader = isDesktop ? DialogHeader : DrawerHeader;

  return (
    <ResponsiveDialogHeader
      // Clear of the corner ×: a phone's sits 12px in, a dialog's 4px into its 24px padding.
      className={cn(className, cornerClose && 'max-md:pr-14 md:pr-6')}
      {...props}
    >
      {children}
    </ResponsiveDialogHeader>
  );
};

const ResponsiveDialogTitle = ({className, children, ...props}: ResponsiveDialogProps) => {
  const {isDesktop} = useResponsiveDialogContext();
  const ResponsiveDialogTitle = isDesktop ? DialogTitle : DrawerTitle;

  return (
    <ResponsiveDialogTitle className={className} {...props}>
      {children}
    </ResponsiveDialogTitle>
  );
};

const ResponsiveDialogBody = ({className, children, ...props}: ResponsiveDialogProps) => {
  return (
    <div className={cn('px-4 md:px-0', className)} {...props}>
      {children}
    </div>
  );
};

const ResponsiveDialogFooter = ({className, children, ...props}: ResponsiveDialogProps) => {
  const {isDesktop} = useResponsiveDialogContext();
  const ResponsiveDialogFooter = isDesktop ? DialogFooter : DrawerFooter;

  return (
    <ResponsiveDialogFooter className={className} {...props}>
      {children}
    </ResponsiveDialogFooter>
  );
};

export {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogCornerClose,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
};
