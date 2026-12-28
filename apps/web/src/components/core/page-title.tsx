import type {ComponentProps} from 'react';

const TITLE =
  'grid min-h-control content-center pt-display-top font-display text-title text-[length:var(--text-title-fit)] text-ink outline-none';

export function PageTitle({
  as: Title = 'h1',
  besideSign = false,
  ...props
}: Omit<ComponentProps<'h1'>, 'className'> & {as?: 'h1' | 'h2'; besideSign?: boolean}) {
  return (
    <Title
      {...props}
      className={
        besideSign ? `${TITLE} max-wide:text-[length:var(--text-title-beside-sign)]` : TITLE
      }
    />
  );
}
