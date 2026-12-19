import {ScrollArea as BaseScrollArea} from '@base-ui/react/scroll-area';
import type {ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

const COARSE_POINTER =
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

type ScrollAreaProps = {
  className?: string;
  viewportClassName?: string;
  viewportRef?: Ref<HTMLDivElement>;
  children?: ReactNode;
};

export function ScrollArea({className, viewportClassName, viewportRef, children}: ScrollAreaProps) {
  if (COARSE_POINTER)
    return (
      <div
        ref={viewportRef}
        className={cn('overflow-auto overscroll-contain', className, viewportClassName)}
      >
        {children}
      </div>
    );
  return (
    <BaseScrollArea.Root className={cn('relative flex flex-col', className)}>
      <BaseScrollArea.Viewport
        ref={viewportRef}
        className={cn('min-h-0 flex-1 overscroll-contain rounded-[inherit]', viewportClassName)}
      >
        {children}
      </BaseScrollArea.Viewport>
      <BaseScrollArea.Scrollbar className='group/bar flex w-scrollbar touch-none justify-end py-px opacity-0 transition-opacity duration-change select-none data-hovering:opacity-100 data-scrolling:opacity-100'>
        <BaseScrollArea.Thumb className='w-scroll-thumb rounded-full bg-handle group-hover/bar:w-scrollbar group-hover/bar:bg-ink-quiet' />
      </BaseScrollArea.Scrollbar>
    </BaseScrollArea.Root>
  );
}
