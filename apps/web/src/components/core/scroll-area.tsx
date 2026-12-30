import {ScrollArea as BaseScrollArea} from '@base-ui/react/scroll-area';
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';

import {cn} from '@/utils/cn';
import {holdPlace, sharedScrollersHold} from '@/utils/hold-place';

import {EdgeFades} from './edge-fades';
import {keepFocusClear} from './keep-focus-clear';
import {useMeasured} from './use-measured';

const COARSE_POINTER =
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

function useHeldPlace(view: RefObject<HTMLElement | null>, holds = true) {
  useEffect(
    () => (holds && sharedScrollersHold() ? holdPlace(view.current, view.current!) : undefined),
    [view, holds],
  );
}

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
  const view = useRef<HTMLDivElement>(null);
  useHeldPlace(view, !sideways);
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
      <div
        {...props}
        className={cn('scroll-ring relative flex flex-col', !isPage && 'isolate', className)}
      >
        <TouchScroller
          box={view}
          label={label}
          sideways={sideways}
          {...page}
          className={cn(
            'relative min-h-0 flex-1 overflow-auto rounded-[inherit] outline-none',
            !isPage && 'fade-room',
            overscroll,
            viewportClassName,
          )}
        >
          {children}
        </TouchScroller>
        {!isPage && <EdgeFades scroller={view} />}
      </div>
    );
  return (
    <BaseScrollArea.Root
      {...props}
      className={cn('scroll-ring relative flex flex-col', !isPage && 'isolate', className)}
    >
      <BaseScrollArea.Viewport
        ref={view}
        role='group'
        aria-label={label}
        {...page}
        className={cn(
          'relative min-h-0 flex-1 rounded-[inherit] overflow-lengths-stay outline-none',
          !isPage && 'fade-room',
          overscroll,
          viewportClassName,
        )}
      >
        {children}
      </BaseScrollArea.Viewport>
      {!isPage && <EdgeFades scroller={view} />}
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

export function AppScroller({
  children,
  ...props
}: Pick<ComponentProps<'div'>, 'children' | 'onKeyUp'>) {
  const view = useRef<HTMLDivElement>(null);
  useHeldPlace(view);
  const page = {
    ...props,
    'data-page-scroller': '',
    className:
      'relative min-h-0 flex-1 overflow-x-hidden! overflow-lengths-stay overscroll-contain max-md:overscroll-auto',
  };
  const room = 'max-wide:pb-dock-band';
  if (COARSE_POINTER)
    return (
      <div ref={view} {...page} className={cn(page.className, 'overflow-y-auto')}>
        <div className={room}>{children}</div>
      </div>
    );
  return (
    <BaseScrollArea.Root className='flex min-h-0 flex-1 flex-col overflow-hidden'>
      <BaseScrollArea.Viewport ref={view} {...page} tabIndex={undefined}>
        <BaseScrollArea.Content className={cn(room, 'min-w-0!')}>{children}</BaseScrollArea.Content>
      </BaseScrollArea.Viewport>
      <BaseScrollArea.Scrollbar className='group/bar z-30 flex w-2.5 touch-none justify-end py-px select-none'>
        <BaseScrollArea.Thumb className='w-1.5 rounded-full bg-scrollbar-thumb transition-[width,background-color] duration-press ease-settle group-hover/bar:w-full group-hover/bar:bg-scrollbar-thumb-held group-active/bar:w-full group-active/bar:bg-scrollbar-thumb-held motion-reduce:transition-none' />
      </BaseScrollArea.Scrollbar>
    </BaseScrollArea.Root>
  );
}

// Safari: a scrolling box takes the keyboard's focus only with a tab stop of its own.
function TouchScroller({
  box,
  label,
  sideways,
  ...props
}: ComponentProps<'div'> & {
  box: RefObject<HTMLDivElement | null>;
  label: string;
  sideways: boolean;
}) {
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
