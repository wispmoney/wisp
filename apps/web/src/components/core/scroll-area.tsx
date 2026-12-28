import {ScrollArea as BaseScrollArea} from '@base-ui/react/scroll-area';
import {type ComponentProps, type ReactNode, useRef, useState} from 'react';

import {cn} from '@/utils/cn';

import {keepFocusClear} from './keep-focus-clear';
import {useMeasured} from './use-measured';

const COARSE_POINTER =
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

type ScrollAreaProps = {
  label: string;
  isBesidePage?: boolean;
  isPage?: boolean;
  sideways?: boolean;
  'data-popup-body'?: boolean;
  'data-side-scroller'?: string;
  className?: string;
  viewportClassName?: string;
  children?: ReactNode;
};

export function ScrollArea({
  label,
  isBesidePage = false,
  isPage = false,
  sideways = false,
  className,
  viewportClassName,
  children,
  ...props
}: ScrollAreaProps) {
  const overscroll = cn(
    !isBesidePage && !sideways && 'overscroll-contain',
    isBesidePage && 'overscroll-auto data-has-overflow-y:overscroll-contain',
    sideways && 'overscroll-x-contain overscroll-y-auto',
  );
  const page = {
    ...(isPage && {'data-page-scroller': ''}),
    ...(!sideways && {onKeyUp: keepFocusClear}),
  };
  if (COARSE_POINTER)
    return (
      <TouchScroller
        label={label}
        sideways={sideways}
        {...page}
        {...props}
        className={cn(
          'relative overflow-auto focus-ring focus-inside focus-visible:z-31',
          overscroll,
          className,
          viewportClassName,
        )}
      >
        {children}
      </TouchScroller>
    );
  return (
    <BaseScrollArea.Root {...props} className={cn('scroll-ring relative flex flex-col', className)}>
      <BaseScrollArea.Viewport
        role='group'
        aria-label={label}
        {...page}
        className={cn(
          'relative min-h-0 flex-1 rounded-[inherit] outline-none',
          overscroll,
          viewportClassName,
        )}
      >
        {children}
      </BaseScrollArea.Viewport>
      {sideways ? (
        <BaseScrollArea.Scrollbar
          orientation='horizontal'
          className='group/bar z-21 flex h-scrollbar touch-none items-end px-px select-none'
        >
          <BaseScrollArea.Thumb className='h-scroll-thumb rounded-full bg-handle group-hover/bar:bg-ink-quiet' />
        </BaseScrollArea.Scrollbar>
      ) : (
        <BaseScrollArea.Scrollbar className='group/bar z-21 flex w-scrollbar touch-none justify-end py-px opacity-0 transition-opacity duration-change select-none data-hovering:opacity-100 data-scrolling:opacity-100'>
          <BaseScrollArea.Thumb className='w-scroll-thumb rounded-full bg-handle group-hover/bar:bg-ink-quiet' />
        </BaseScrollArea.Scrollbar>
      )}
    </BaseScrollArea.Root>
  );
}

// Safari: a scrolling box takes the keyboard's focus only with a tab stop of its own.
function TouchScroller({
  label,
  sideways,
  ...props
}: ComponentProps<'div'> & {label: string; sideways: boolean}) {
  const box = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  useMeasured(
    box,
    sideways ? '' : null,
    ({children}) => [...children],
    ({scrollWidth, clientWidth}) => setOverflows(scrollWidth > clientWidth),
  );
  return (
    <div
      ref={box}
      role='group'
      aria-label={label}
      tabIndex={overflows ? 0 : undefined}
      {...props}
    />
  );
}
