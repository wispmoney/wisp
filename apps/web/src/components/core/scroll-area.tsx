import {ScrollArea as BaseScrollArea} from '@base-ui/react/scroll-area';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

const COARSE_POINTER =
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

type ScrollAreaProps = {
  label: string;
  isBesidePage?: boolean;
  isPage?: boolean;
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
  className,
  viewportClassName,
  children,
  ...props
}: ScrollAreaProps) {
  const overscroll = isBesidePage
    ? 'overscroll-auto data-has-overflow-y:overscroll-contain'
    : 'overscroll-contain';
  const pageMark = isPage ? '' : undefined;
  if (COARSE_POINTER)
    return (
      <div
        role='group'
        aria-label={label}
        data-page-scroller={pageMark}
        {...props}
        className={cn(
          'overflow-auto focus-ring focus-inside focus-visible:z-31',
          overscroll,
          className,
          viewportClassName,
        )}
      >
        {children}
      </div>
    );
  return (
    <BaseScrollArea.Root {...props} className={cn('scroll-ring relative flex flex-col', className)}>
      <BaseScrollArea.Viewport
        role='group'
        aria-label={label}
        data-page-scroller={pageMark}
        className={cn(
          'min-h-0 flex-1 rounded-[inherit] outline-none',
          overscroll,
          viewportClassName,
        )}
      >
        {children}
      </BaseScrollArea.Viewport>
      <BaseScrollArea.Scrollbar className='group/bar z-21 flex w-scrollbar touch-none justify-end py-px opacity-0 transition-opacity duration-change select-none data-hovering:opacity-100 data-scrolling:opacity-100'>
        <BaseScrollArea.Thumb className='w-scroll-thumb rounded-full bg-handle group-hover/bar:bg-ink-quiet' />
      </BaseScrollArea.Scrollbar>
    </BaseScrollArea.Root>
  );
}
