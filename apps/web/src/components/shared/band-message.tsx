import type {ReactNode, Ref} from 'react';

import {MessageHeading} from '@/components/core/section-heading';

type BandMessageProps = {
  title: string;
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
  after?: ReactNode;
};

export function BandMessage({title, headingRef, children, after}: BandMessageProps) {
  return (
    <section aria-label={title} className='font-text text-copy text-ink'>
      <MessageHeading ref={headingRef} title={title} />
      <p className='mt-1.5 max-w-[62ch] text-balance wrap-anywhere text-ink-quiet'>{children}</p>
      {after}
    </section>
  );
}
