import {X} from 'lucide-react';
import * as React from 'react';

import {keepOpenForNotices} from '@/components/core/notice';
import {wasPressedOverLayer} from '@/components/core/page-marks';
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
import {LayerStepContext} from '@/hooks/use-layer-step';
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
  ownScroll?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  onCloseAutoFocus?: (event: Event) => void;
  onOpenAutoFocus?: (event: Event) => void;
}) => {
  const {isDesktop, side, close} = useResponsiveDialogContext();
  const ResponsiveDialogContent = CONTENT[contentKind(isDesktop, side)];
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(close);
  const step = React.useRef<(() => void) | null>(null);
  const stepBack = (event: CustomEvent<{originalEvent: Event}>) => {
    keepOpenForNotices(event);
    if (!step.current || event.defaultPrevented || wasPressedOverLayer(event.detail.originalEvent))
      return;
    event.preventDefault();
    step.current();
  };

  return (
    <ResponsiveDialogContent
      ref={escapeRef}
      className={cn(
        side &&
          ownScroll &&
          (isDesktop ? 'w-full max-w-lg gap-0 p-0' : 'max-h-[90dvh] overflow-hidden'),
        className,
      )}
      onEscapeKeyDown={escapeToTopmost}
      onPointerDownOutside={stepBack}
      data-side-sheet={isDesktop && side ? '' : undefined}
      {...(isDesktop && {closeButton: dismiss === 'close'})}
      {...(isDesktop && !side && {ownScroll})}
      {...props}
    >
      {!isDesktop && dismiss === 'close' && (
        <div className='sticky top-0 z-20 h-0 w-full shrink-0'>
          <ResponsiveDialogCornerClose label='Close' className='top-1.5' />
        </div>
      )}
      <CornerCloseContext.Provider value={dismiss === 'close'}>
        <LayerStepContext.Provider value={step}>{children}</LayerStepContext.Provider>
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
    <ResponsiveDialogFooter
      className={cn('md:grid md:auto-cols-fr md:grid-flow-col', className)}
      {...props}
    >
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
