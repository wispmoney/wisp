import type {ComponentProps} from 'react';

import {useScrolledAbove} from '@/hooks/use-scrolled-above';
import {cn} from '@/utils/cn';

import {PhoneFrameTop} from './phone-frame';

const PAGE_HEADER =
  'flex h-12 items-center gap-2 bg-background px-(--page-inset) max-md:min-w-0 max-md:flex-1 max-sm:gap-1 md:-mx-(--page-inset) md:-mt-2.75 md:border-b md:border-transparent md:pt-px';

const PINNED_PAGE_HEADER =
  'transition-colors duration-200 motion-reduce:transition-none lg:sticky lg:top-0 lg:z-20 lg:data-stuck:border-border [@media(max-height:30rem)]:static';

const WRAPPING_PAGE_HEADER = 'h-auto min-h-12 max-md:flex-wrap max-md:pt-px max-md:[&>h1]:my-2.5';

const FRAME_PHONE_ROW =
  'h-auto min-h-0 [--page-inset:var(--spacing-edge)] max-md:flex-wrap wide:hidden md:mt-0 md:border-b-0 md:pt-0';

export function PageHeader({
  pinned = false,
  wrap = false,
  phoneRow = false,
  className,
  ...props
}: ComponentProps<'div'> & {
  pinned?: boolean;
  wrap?: boolean;
  phoneRow?: boolean;
}) {
  const [marker, stuck] = useScrolledAbove();
  return (
    <>
      <div
        ref={marker}
        aria-hidden='true'
        className='relative -top-2.75 flow-root max-md:top-0 max-md:-mb-px max-md:h-px'
      />
      <PhoneFrameTop>
        <div
          data-testid='page-title-row'
          data-frame-row={phoneRow || undefined}
          data-pinned-header={pinned || undefined}
          data-stuck={stuck || undefined}
          className={cn(
            PAGE_HEADER,
            pinned && PINNED_PAGE_HEADER,
            wrap && WRAPPING_PAGE_HEADER,
            phoneRow && FRAME_PHONE_ROW,
            className,
          )}
          {...props}
        />
      </PhoneFrameTop>
    </>
  );
}
