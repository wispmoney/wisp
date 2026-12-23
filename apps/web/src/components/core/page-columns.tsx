import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type PageColumnsProps = {
  main: ReactNode;
  side?: ReactNode;
  sideLabel?: string;
};

export function PageFrame({className, ...props}: ComponentProps<'div'>) {
  return <div className={cn('mx-auto w-full max-w-page px-edge', className)} {...props} />;
}

export function PageColumns({main, side, sideLabel}: PageColumnsProps) {
  return (
    <PageFrame className='wide:grid wide:grid-cols-[minmax(0,1.75fr)_minmax(var(--spacing-side),1fr)] wide:gap-columns'>
      <div className='min-w-0'>{main}</div>
      {side && (
        <aside
          aria-label={sideLabel}
          className='hidden wide:sticky wide:top-6 wide:flex wide:max-h-side-height wide:min-w-0 wide:flex-col wide:self-start wide:border-l wide:border-rule wide:pl-columns'
        >
          {side}
        </aside>
      )}
    </PageFrame>
  );
}
