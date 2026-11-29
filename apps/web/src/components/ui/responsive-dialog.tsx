import {X} from 'lucide-react';
import * as React from 'react';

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
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';

interface BaseProps {
  children: React.ReactNode;
}

interface RootResponsiveDialogProps extends BaseProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** On desktop, a sheet along the window's right edge instead of a centred dialog; phones keep the bottom sheet. */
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

/** How each open dialog closes, by its content element, so Escape can reach the dialog on top. */
const closeByContent = new WeakMap<Element, () => void>();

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

/** A 44px close button in the top corner of a full-height sheet whose own close button is hidden. */
const ResponsiveDialogCornerClose = ({label, className}: {label: string; className?: string}) => (
  <ResponsiveDialogClose
    aria-label={label}
    className={cn(
      'absolute top-3 right-3 z-20 inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      className,
    )}
  >
    <X className='h-4 w-4' aria-hidden='true' />
    <span className='sr-only'>{label}</span>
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

/** Whether the open dialog has a corner × its header must stay clear of. */
const CornerCloseContext = React.createContext(false);

const ResponsiveDialogContent = ({
  className,
  children,
  dismiss,
  ownScroll,
  ...props
}: ResponsiveDialogProps & {
  dismiss: Dismiss;
  /** The centred dialog's content scrolls its own parts (`DialogContent`); sheets always do. */
  ownScroll?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  /** Where focus goes once it closes, for a dialog opened from more than one place. */
  onCloseAutoFocus?: (event: Event) => void;
  /** Replaces focusing the first control on open; call `preventDefault` and focus something else. */
  onOpenAutoFocus?: (event: Event) => void;
}) => {
  const {isDesktop, side, close} = useResponsiveDialogContext();
  const ResponsiveDialogContent = !isDesktop ? DrawerContent : side ? SheetContent : DialogContent;
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const closeRef = React.useRef(close);
  React.useEffect(() => {
    closeRef.current = close;
  });
  const registerContent = React.useCallback((node: HTMLDivElement | null) => {
    contentRef.current = node;
    if (node) closeByContent.set(node, () => closeRef.current());
  }, []);
  /**
   * Escape closes the dialog on top. Radix hands its Escape listener to a dialog opened over another one a render
   * later, so until then the dialog beneath gets the key; it closes the top one instead of itself and everything on it.
   */
  const escapeToTopmost = (event: KeyboardEvent) => {
    const open = document.querySelectorAll('[role="dialog"][data-state="open"]');
    const topmost = open[open.length - 1];
    if (!topmost || topmost === contentRef.current) return;
    event.preventDefault();
    closeByContent.get(topmost)?.();
  };

  return (
    <ResponsiveDialogContent
      ref={registerContent}
      className={className}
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
          <ResponsiveDialogCornerClose label='Close' className='top-1.5 bg-background' />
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
