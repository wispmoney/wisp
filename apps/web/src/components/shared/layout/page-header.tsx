import type {ComponentProps} from 'react';

import {useScrolledAbove} from '@/hooks/use-scrolled-above';
import {cn} from '@/utils/cn';

import {PhoneFrameTop} from './phone-frame';

/**
 * The 48px title row of a top-level page. On phones it is the frame's top. From `md` it stands 11px over the title's
 * 26px line (1px of padding answers its hairline), so it pulls itself up that far for the title to start where other
 * pages' do. What follows it starts 16px below it.
 */
const PAGE_HEADER =
  'flex h-12 items-center gap-2 bg-background px-(--page-inset) max-md:min-w-0 max-md:flex-1 max-sm:gap-1 md:-mx-(--page-inset) md:-mt-2.75 md:border-b md:border-transparent md:pt-px';

const PINNED_PAGE_HEADER =
  'transition-colors duration-200 motion-reduce:transition-none lg:sticky lg:top-0 lg:z-20 lg:data-stuck:border-border [@media(max-height:30rem)]:static';

// A wrapped row keeps the title's line at the row's full height, so the title stays where other pages' is.
const WRAPPING_PAGE_HEADER = 'h-auto min-h-12 max-md:flex-wrap max-md:pt-px max-md:[&>h1]:my-2.5';

export function PageHeader({
  pinned = false,
  wrap = false,
  className,
  ...props
}: ComponentProps<'div'> & {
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
        ref={marker}
        aria-hidden='true'
        className='relative -top-2.75 flow-root max-md:top-0 max-md:-mb-px max-md:h-px'
      />
      <PhoneFrameTop>
        <div
          data-testid='page-title-row'
          data-pinned-header={pinned || undefined}
          data-stuck={stuck || undefined}
          data-wraps={wrap || undefined}
          className={cn(
            PAGE_HEADER,
            pinned && PINNED_PAGE_HEADER,
            wrap && WRAPPING_PAGE_HEADER,
            className,
          )}
          {...props}
        />
      </PhoneFrameTop>
    </>
  );
}
