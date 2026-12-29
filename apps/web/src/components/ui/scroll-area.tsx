import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area';
import * as React from 'react';

import {EdgeFades} from '@/components/core/edge-fades';
import {cn} from '@/utils/cn';

// Radix: ScrollArea hides the native scrollbar on every device and draws its own, which a touch screen can't drag.
const COARSE_POINTER =
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

const NativeScrollContext = React.createContext<((horizontal: boolean) => void) | null>(null);

type ScrollAreaProps = React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> & {
  viewportProps?: React.ComponentProps<'div'> & Record<`data-${string}`, string | undefined>;
  scrollbarProps?: Pick<
    React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
    'className' | 'style'
  >;
  nested?: boolean;
};

const isPage = (viewport: ScrollAreaProps['viewportProps']) =>
  viewport?.['data-page-scroller'] !== undefined;

const viewportLook = (viewport: ScrollAreaProps['viewportProps']) =>
  cn('h-full w-full rounded-[inherit]', !isPage(viewport) && 'scroll-p-fade-room');

const NESTED_BAR =
  '[[data-scroll-outer]:has(>[data-orientation=vertical][data-state=visible])_&]:right-2.5!';

const ScrollArea = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.Root>,
  ScrollAreaProps
>(({className, children, viewportProps, scrollbarProps, nested, ...props}, ref) => {
  const view = React.useRef<HTMLDivElement>(null);
  if (COARSE_POINTER)
    return (
      <NativeScrollArea ref={ref} className={className} viewportProps={viewportProps} {...props}>
        {children}
      </NativeScrollArea>
    );
  return (
    <ScrollAreaPrimitive.Root
      ref={ref}
      className={cn('relative overflow-hidden', !isPage(viewportProps) && 'isolate', className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        ref={view}
        {...viewportProps}
        className={cn(viewportLook(viewportProps), viewportProps?.className)}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      {!isPage(viewportProps) && <EdgeFades scroller={view} />}
      <ScrollBar
        {...scrollbarProps}
        className={cn(nested && NESTED_BAR, scrollbarProps?.className)}
      />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
});
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName;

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
    const view = React.useRef<HTMLDivElement>(null);
    const [horizontal, setHorizontal] = React.useState(false);
    return (
      <div
        ref={ref}
        dir={dir}
        className={cn('relative overflow-hidden', !isPage(viewportProps) && 'isolate', className)}
        {...props}
      >
        <div
          ref={view}
          data-radix-scroll-area-viewport=''
          {...viewportProps}
          className={cn(viewportLook(viewportProps), viewportProps?.className)}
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
        {!isPage(viewportProps) && <EdgeFades scroller={view} />}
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
        'group/bar flex touch-none justify-end select-none',
        // Radix: sizes the thumb's cross axis from these variables.
        orientation === 'vertical' &&
          'w-2.5 py-px [--radix-scroll-area-thumb-width:0.375rem] hover:[--radix-scroll-area-thumb-width:0.625rem] active:[--radix-scroll-area-thumb-width:0.625rem]',
        orientation === 'horizontal' &&
          'h-2.5 flex-col px-px [--radix-scroll-area-thumb-height:0.375rem] hover:[--radix-scroll-area-thumb-height:0.625rem] active:[--radix-scroll-area-thumb-height:0.625rem]',
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb className='relative shrink-0 rounded-full bg-scrollbar-thumb transition-[width,height,background-color] duration-150 ease-out group-hover/bar:bg-input group-active/bar:bg-input motion-reduce:transition-none' />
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

type NativeScrollerProps = React.ComponentPropsWithoutRef<'div'> & {'data-testid'?: string};

function NativeScroller({className, children, ...props}: NativeScrollerProps) {
  const view = React.useRef<HTMLDivElement>(null);
  return (
    <div className={cn('relative isolate flex min-h-0 flex-col', className)}>
      <div
        ref={view}
        className='min-h-0 flex-1 scroll-p-fade-room overflow-y-auto overscroll-contain'
        {...props}
      >
        {children}
      </div>
      <EdgeFades scroller={view} />
    </div>
  );
}

export {NativeScroller, ScrollArea, ScrollBar};
