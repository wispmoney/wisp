import type {ReactNode} from 'react';

/** A message in place of a page's headline figures, at least as tall as they are, so what is under it stays put. */
export function BandMessage({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section aria-label={title} className='grid content-start gap-1 md:min-h-21'>
      <h2 className='text-section-title text-balance'>{title}</h2>
      <p className='max-w-[62ch] text-body-small text-pretty text-muted-foreground'>{children}</p>
      {action}
    </section>
  );
}
