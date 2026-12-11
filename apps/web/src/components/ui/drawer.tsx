import {X} from 'lucide-react';
import * as React from 'react';
import {Drawer as DrawerPrimitive} from 'vaul';

import {Button} from '@/components/ui/button';
import {NativeScrollContext} from '@/hooks/use-native-scroll';
import {cn} from '@/utils/cn';

const Drawer = (props: React.ComponentProps<typeof DrawerPrimitive.Root>) => (
  <DrawerPrimitive.Root {...props} />
);
Drawer.displayName = 'Drawer';

const DrawerTrigger = DrawerPrimitive.Trigger;

const DrawerPortal = DrawerPrimitive.Portal;

const DrawerClose = DrawerPrimitive.Close;

/**
 * The corner × of a drawer with nothing to confirm, labelled Close. Place it in a `relative` header; the default sits
 * level with a 56px row.
 */
const DrawerCornerClose = ({className}: {className?: string}) => (
  <DrawerPrimitive.Close asChild>
    <Button
      variant='ghost'
      size='icon'
      className={cn('absolute top-1.5 right-2 size-11 text-muted-foreground', className)}
      aria-label='Close'
    >
      <X aria-hidden='true' />
    </Button>
  </DrawerPrimitive.Close>
);

const DrawerOverlay = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Overlay>
>(({className, ...props}, ref) => (
  <DrawerPrimitive.Overlay
    ref={ref}
    className={cn('overlay-motion fixed inset-0 z-50 bg-scrim/60 dark:bg-scrim/85', className)}
    {...props}
  />
));
DrawerOverlay.displayName = DrawerPrimitive.Overlay.displayName;

// Browser bars and rounding also shorten the visual viewport, by less than any on-screen keyboard does.
const KEYBOARD_MIN_HEIGHT = 100;

function subscribeToVisualViewport(onChange: () => void) {
  window.visualViewport?.addEventListener('resize', onChange);
  return () => window.visualViewport?.removeEventListener('resize', onChange);
}

/** The height the on-screen keyboard leaves in view, or null while none is open. */
function useHeightAboveKeyboard() {
  return React.useSyncExternalStore(
    subscribeToVisualViewport,
    () => {
      const viewport = window.visualViewport;
      // A pinch-zoomed page also has a short visual viewport; its height times the zoom is the room in layout pixels.
      const height = viewport ? viewport.height * viewport.scale : window.innerHeight;
      return window.innerHeight - height > KEYBOARD_MIN_HEIGHT ? Math.round(height) : null;
    },
    () => null,
  );
}

const DrawerContent = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Content>
>(({className, children, style, ...props}, ref) => {
  const aboveKeyboard = useHeightAboveKeyboard();
  const content = React.useRef<HTMLDivElement | null>(null);
  const setContent = (node: HTMLDivElement | null) => {
    content.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  // vaul writes a `bottom` and a height on the sheet for the on-screen keyboard, and counts keyboard height changes to
  // tell open from closed: a keyboard that changes height once makes it miss the close and leave both in place. Its
  // `repositionInputs` stays on, as that also holds iOS Safari's page still under a focused field. So this places the
  // sheet while the keyboard is open, and clears what vaul wrote once it has closed.
  React.useEffect(() => {
    if (aboveKeyboard !== null) return;
    content.current?.style.removeProperty('bottom');
    content.current?.style.removeProperty('height');
  }, [aboveKeyboard]);
  return (
    <DrawerPortal>
      <DrawerOverlay />
      <DrawerPrimitive.Content
        ref={setContent}
        className={cn(
          'overlay-motion fixed inset-x-0 bottom-0 z-50 mt-24 flex h-auto max-h-[calc(100dvh-(--spacing(4)))] flex-col overflow-y-auto overscroll-contain rounded-t-lg border bg-card text-card-foreground after:hidden',
          className,
          aboveKeyboard !== null && 'h-auto!',
        )}
        style={
          aboveKeyboard === null
            ? style
            : {
                ...style,
                bottom: `${window.innerHeight - aboveKeyboard}px`,
                maxHeight: `calc(${aboveKeyboard}px - (var(--spacing) * 4))`,
              }
        }
        {...props}
      >
        <div className='mx-auto mt-4 h-2 w-25 shrink-0 rounded-full bg-muted' />
        <NativeScrollContext.Provider value>{children}</NativeScrollContext.Provider>
      </DrawerPrimitive.Content>
    </DrawerPortal>
  );
});
DrawerContent.displayName = 'DrawerContent';

const DrawerHeader = ({className, ...props}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn('grid gap-0.5 px-4 pt-4 pb-3 text-center sm:text-left', className)}
    {...props}
  />
);
DrawerHeader.displayName = 'DrawerHeader';

const DrawerFooter = ({className, ...props}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      'mt-auto flex shrink-0 flex-col gap-2 p-4 pb-[calc(--spacing(4)+env(safe-area-inset-bottom))]',
      className,
    )}
    {...props}
  />
);
DrawerFooter.displayName = 'DrawerFooter';

const DrawerTitle = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Title>
>(({className, ...props}, ref) => (
  <DrawerPrimitive.Title ref={ref} className={cn('text-section-title', className)} {...props} />
));
DrawerTitle.displayName = DrawerPrimitive.Title.displayName;

const DrawerDescription = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Description>
>(({className, ...props}, ref) => (
  <DrawerPrimitive.Description
    ref={ref}
    className={cn('text-body-small text-muted-foreground', className)}
    {...props}
  />
));
DrawerDescription.displayName = DrawerPrimitive.Description.displayName;

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerCornerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
};
