import type {ReactNode} from 'react';

export function BankLine({
  icon,
  children,
  action,
  'data-testid': testId,
}: {
  icon: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  'data-testid'?: string;
}) {
  return (
    <div
      className='flex min-h-row flex-wrap items-center gap-x-row-gap py-1.5 font-text text-detail text-ink-quiet'
      data-testid={testId}
    >
      <span className='flex min-w-0 flex-[1_1_calc(var(--spacing-title-room)+var(--spacing-mark))] items-center gap-row-gap'>
        <span
          aria-hidden
          className='grid w-mark shrink-0 place-items-center [&_svg]:size-4.5 [&_svg]:icon-stroke'
        >
          {icon}
        </span>
        <span className='min-w-0 flex-1 text-balance wrap-anywhere'>{children}</span>
      </span>
      {action && <span className='ml-auto flex'>{action}</span>}
    </div>
  );
}
