import {type ComponentProps, useCallback, useState} from 'react';

import {cn} from '@/utils/cn';
import {pageScroller} from '@/utils/page-scroller';

/**
 * The 48px title row of a top-level page. It stands 11px over the title's 26px line (1px of padding answers its
 * hairline), so it pulls itself up that far for the title to start where other pages' do. What follows it starts
 * 16px below it.
 */
const PAGE_HEADER =
  '-mx-(--page-inset) -mt-2.75 flex h-12 items-center gap-2 border-b border-transparent bg-background px-(--page-inset) pt-px max-sm:gap-1';

const PINNED_PAGE_HEADER =
  'transition-colors duration-200 motion-reduce:transition-none lg:sticky lg:top-0 lg:z-20 lg:data-stuck:border-border [@media(max-height:30rem)]:static';

// A wrapped row keeps the title's line at the row's full height, so the title stays where other pages' is.
const WRAPPING_PAGE_HEADER = 'h-auto min-h-12 max-md:flex-wrap max-md:[&>h1]:my-2.5';

export function PageHeader({
  pinned = false,
  wrap = false,
  className,
  ...props
}: ComponentProps<'header'> & {
  /** From `lg`, the row stays at the top of the page while it scrolls. */
  pinned?: boolean;
  /** Below `md`, the controls after the title may wrap onto lines of their own. */
  wrap?: boolean;
}) {
  const [marker, stuck] = useScrolledAbove();
  return (
    <>
      {/* Where the row's top would scroll to. Its own formatting context keeps the row's pull-up inside the page
          instead of collapsing into the page's top margin. */}
      <div
        ref={pinned ? marker : undefined}
        aria-hidden='true'
        className='relative -top-2.75 flow-root'
      />
      <header
        data-pinned-header={pinned || undefined}
        data-stuck={(pinned && stuck) || undefined}
        className={cn(
          PAGE_HEADER,
          pinned && PINNED_PAGE_HEADER,
          wrap && WRAPPING_PAGE_HEADER,
          className,
        )}
        {...props}
      />
    </>
  );
}

function useScrolledAbove() {
  const [above, setAbove] = useState(false);
  const ref = useCallback((marker: HTMLElement | null) => {
    if (!marker) return;
    let observer: IntersectionObserver | undefined;
    let root: HTMLElement | null | undefined;
    const observe = () => {
      if (observer && pageScroller() === root) return;
      observer?.disconnect();
      root = pageScroller();
      observer = new IntersectionObserver(
        ([entry]) => setAbove(entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0)),
        {root},
      );
      observer.observe(marker);
    };
    observe();
    window.addEventListener('resize', observe);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', observe);
    };
  }, []);
  return [ref, above] as const;
}
