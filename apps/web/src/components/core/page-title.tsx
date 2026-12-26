import type {ComponentProps} from 'react';

export function PageTitle(props: Omit<ComponentProps<'h1'>, 'className'>) {
  return (
    <h1
      {...props}
      className='grid min-h-control content-center pt-display-top font-display text-title text-[length:var(--text-title-fit)] text-ink outline-none'
    />
  );
}
