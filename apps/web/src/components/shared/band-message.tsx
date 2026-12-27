import type {ReactNode} from 'react';

import {MessageHeading} from '@/components/core/section-heading';

type BandMessageProps = {
  title: string;
  children: ReactNode;
  after?: ReactNode;
};

export function BandMessage({title, children, after}: BandMessageProps) {
  return (
    <section aria-label={title} className='font-text text-copy text-ink'>
      <MessageHeading title={title} />
      <p className='mt-1.5 max-w-[62ch] text-balance wrap-anywhere text-ink-quiet'>{children}</p>
      {after}
    </section>
  );
}
