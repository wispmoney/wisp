import type {ComponentProps} from 'react';

export function PageTitle({
  as: Title = 'h1',
  ...props
}: Omit<ComponentProps<'h1'>, 'className'> & {as?: 'h1' | 'h2'}) {
  return (
    <Title
      {...props}
      className='grid min-h-control content-center pt-display-top font-display text-title text-[length:var(--text-title-fit)] text-ink outline-none'
    />
  );
}
