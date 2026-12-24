import type {ComponentProps, ReactNode} from 'react';

import {PageHeader} from '@/components/shared/layout/page-header';
import {cn} from '@/utils/cn';

type PageColumnsProps = {
  main: ReactNode;
  side?: ReactNode;
  sideLabel?: string;
  className?: string;
};

type PageFrameProps = ComponentProps<'div'> & {
  phoneRow?: ReactNode;
};

export function PageFrame({phoneRow, className, children, ...props}: PageFrameProps) {
  return (
    <div
      className={cn(
        'mx-auto w-full max-w-page px-edge pt-page-top',
        phoneRow &&
          'has-data-framed-title:pt-0 wide:has-data-framed-title:pt-page-top short:has-data-framed-title:pt-3.5',
        className,
      )}
      {...props}
    >
      {phoneRow && (
        <PageHeader
          wrap
          className='min-h-0 [--page-inset:var(--spacing-edge)] max-md:pt-page-top wide:hidden md:mt-0 md:border-b-0 md:pt-0'
        >
          {phoneRow}
        </PageHeader>
      )}
      {children}
    </div>
  );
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
          className='hidden wide:sticky wide:top-6 wide:flex wide:min-w-0 wide:flex-col wide:self-start wide:border-l wide:border-rule wide:pl-columns'
        >
          {side}
        </aside>
      )}
    </div>
  );
}
