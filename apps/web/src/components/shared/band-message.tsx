import type {ReactNode} from 'react';

export function BandMessage({title, children}: {title: string; children: ReactNode}) {
  return (
    <section aria-label={title} className='grid content-start gap-1 md:min-h-21'>
      <h2 className='text-section-title text-balance'>{title}</h2>
      <p className='max-w-[62ch] text-body-small text-pretty text-muted-foreground'>{children}</p>
    </section>
  );
}
