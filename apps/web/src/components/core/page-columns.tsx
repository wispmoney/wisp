import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type PageColumnsProps = {
  main: ReactNode;
  side?: ReactNode;
  sideLabel?: string;
  className?: string;
};

export function PageFrame({className, ...props}: ComponentProps<'div'>) {
  return <div className={cn('mx-auto w-full max-w-page px-edge', className)} {...props} />;
}

export function PageColumns({main, side, sideLabel, className}: PageColumnsProps) {
  return (
    <div
      className={cn(
        'wide:grid wide:grid-cols-[minmax(0,1.75fr)_minmax(var(--spacing-side),1fr)] wide:gap-columns',
        className,
      )}
    >
      <div className='min-w-0'>{main}</div>
      {side && (
        <aside
          aria-label={sideLabel}
          className='hidden wide:sticky wide:top-6 wide:mt-6 wide:flex wide:min-w-0 wide:flex-col wide:self-start wide:border-l wide:border-rule wide:pl-columns'
        >
          {side}
        </aside>
      )}
    </div>
  );
}
