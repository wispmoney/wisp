import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area';
import * as React from 'react';

import {cn} from '@/utils/cn';

// Radix hides the native bar on every device and draws its own, which touch screens neither need nor drag. A touch
// screen keeps a plain native scroller with its overlay bar instead. Read once: a device's primary pointer doesn't
// change while a page is open, and switching later would remount everything inside.
const COARSE_POINTER =
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/** Lets a horizontal `ScrollBar` inside a native scroller turn on its sideways scrolling. */
const NativeScrollContext = React.createContext<((horizontal: boolean) => void) | null>(null);

type ScrollAreaProps = React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> & {
  viewportProps?: React.ComponentPropsWithoutRef<'div'> &
    Record<`data-${string}`, string | undefined>;
  /** The vertical bar's own class and style, for an area whose bar must clear what is pinned over it. */
  scrollbarProps?: Pick<
    React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
    'className' | 'style'
  >; /** Sits inside another scroll area: while that one shows its bar, this bar moves in beside it so both can be dragged. */
  nested?: boolean;
};

const NESTED_BAR =
  '[[data-radix-scroll-area-viewport]:has(~[data-orientation=vertical][data-state=visible])_&]:right-2.5!';

const ScrollArea = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.Root>,
  ScrollAreaProps
>(({className, children, viewportProps, scrollbarProps, nested, ...props}, ref) => {
  if (COARSE_POINTER)
    return (
      <NativeScrollArea ref={ref} className={className} viewportProps={viewportProps} {...props}>
        {children}
      </NativeScrollArea>
    );
  return (
    <ScrollAreaPrimitive.Root
      ref={ref}
      className={cn('relative overflow-hidden', className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        {...viewportProps}
        className={cn('h-full w-full rounded-[inherit]', viewportProps?.className)}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar
        {...scrollbarProps}
        className={cn(nested && NESTED_BAR, scrollbarProps?.className)}
      />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
});
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName;

// The same shape as Radix's (root, viewport, a wrapper round the content) and the same viewport attribute, so styles
// and code that reach the viewport or its wrapper work on either.
const NativeScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(
  (
    {
      className,
      children,
      viewportProps,
      scrollbarProps: _scrollbarProps,
      nested: _nested,
      type: _type,
      scrollHideDelay: _scrollHideDelay,
      dir,
      ...props
    },
    ref,
  ) => {
    const [horizontal, setHorizontal] = React.useState(false);
    return (
      <div ref={ref} dir={dir} className={cn('relative overflow-hidden', className)} {...props}>
        <div
          data-radix-scroll-area-viewport=''
          {...viewportProps}
          className={cn('h-full w-full rounded-[inherit]', viewportProps?.className)}
          style={{
            overflowX: horizontal ? 'auto' : 'hidden',
            overflowY: 'auto',
            ...viewportProps?.style,
          }}
        >
          <NativeScrollContext.Provider value={setHorizontal}>
            <div>{children}</div>
          </NativeScrollContext.Provider>
        </div>
      </div>
    );
  },
);
NativeScrollArea.displayName = 'NativeScrollArea';

const ScrollBar = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>
>(({className, orientation = 'vertical', ...props}, ref) => {
  if (COARSE_POINTER) return <NativeScrollBar orientation={orientation} />;
  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      ref={ref}
      orientation={orientation}
      className={cn(
        'flex touch-none transition-colors select-none',
        orientation === 'vertical' && 'w-2.5 border-l border-l-transparent p-px',
        orientation === 'horizontal' && 'h-2.5 flex-col border-t border-t-transparent p-px',
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb className='relative flex-1 rounded-full bg-scrollbar-thumb transition-colors hover:bg-input active:bg-input motion-reduce:transition-none' />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  );
});
ScrollBar.displayName = ScrollAreaPrimitive.ScrollAreaScrollbar.displayName;

function NativeScrollBar({orientation}: {orientation: 'vertical' | 'horizontal'}) {
  const setHorizontal = React.useContext(NativeScrollContext);
  React.useLayoutEffect(() => {
    if (orientation !== 'horizontal' || !setHorizontal) return;
    setHorizontal(true);
    return () => setHorizontal(false);
  }, [orientation, setHorizontal]);
  return null;
}

export {ScrollArea, ScrollBar};
