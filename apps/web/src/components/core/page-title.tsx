import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

import {useLineFit} from './use-line-fit';

const TITLE =
  'grid min-h-control content-center pt-display-top font-display text-title text-[length:var(--text-title-fit)] text-ink outline-none';

export function PageTitle({
  as: Title = 'h1',
  ...props
}: Omit<ComponentProps<'h1'>, 'className'> & {as?: 'h1' | 'h2'}) {
  return <Title {...props} className={TITLE} />;
}

export function LongPageTitle({children}: {children: string}) {
  const {scale, copy} = useLineFit(children);
  return (
    <h1 className={cn(TITLE, 'relative min-w-0 flex-1 wrap-anywhere')}>
      {copy}
      <span
        className={cn('tracking-(--text-title--letter-spacing)', scale < 1 && 'whitespace-nowrap')}
        style={scale < 1 ? {fontSize: `${scale}em`} : undefined}
      >
        {children}
      </span>
    </h1>
  );
}
