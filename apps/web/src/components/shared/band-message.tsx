import type {ReactNode} from 'react';

type BandMessageProps = {
  title: string;
  children: ReactNode;
  after?: ReactNode;
};

export function BandMessage({title, children, after}: BandMessageProps) {
  return (
    <section aria-label={title} className='font-text text-copy text-ink'>
      <h2 className='pt-heading-top font-display text-heading text-balance wrap-anywhere'>
        {title}
      </h2>
      <p className='mt-1.5 max-w-[62ch] text-pretty wrap-anywhere text-ink-quiet'>{children}</p>
      {after}
    </section>
  );
}
