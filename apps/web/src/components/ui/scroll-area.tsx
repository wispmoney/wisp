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
  viewportRef?: React.Ref<HTMLDivElement>;
  viewportProps?: React.ComponentPropsWithoutRef<'div'> &
    Record<`data-${string}`, string | undefined>;
};

const ScrollArea = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.Root>,
  ScrollAreaProps
>(({className, children, viewportRef, viewportProps, ...props}, ref) => {
  if (COARSE_POINTER)
    return (
      <NativeScrollArea
        ref={ref}
        className={className}
        viewportRef={viewportRef}
        viewportProps={viewportProps}
        {...props}
      >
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
        ref={viewportRef}
        {...viewportProps}
        className={cn('h-full w-full rounded-[inherit]', viewportProps?.className)}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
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
      viewportRef,
      viewportProps,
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
          ref={viewportRef}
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

/**
 * How much of a scroll area's end a bar pinned over its content covers, set on the area's root, so the vertical
 * scrollbar's track stops where the bar starts. Radix measures the track from the scrollbar's own box, so the thumb
 * still maps the whole scroll range.
 */
export const SCROLL_END_INSET = '--scroll-end-inset';

const ScrollBar = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>
>(({className, orientation = 'vertical', ...props}, ref) => {
  if (COARSE_POINTER) return <NativeScrollBar orientation={orientation} />;
  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      ref={ref}
      orientation={orientation}
      style={
        orientation === 'vertical'
          ? {bottom: `calc(var(--radix-scroll-area-corner-height) + var(${SCROLL_END_INSET}, 0px))`}
          : undefined
      }
      className={cn(
        'flex touch-none transition-colors select-none',
        orientation === 'vertical' && 'w-2.5 border-l border-l-transparent p-px',
        orientation === 'horizontal' && 'h-2.5 flex-col border-t border-t-transparent p-px',
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb className='relative flex-1 rounded-full bg-border' />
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
