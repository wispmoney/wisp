import type {ComponentProps, ReactNode} from 'react';

import {Button} from '@/components/ui/button';
import {cn} from '@/utils/cn';

/** A line under a bank's heading: what the bank needs, and the action that answers it in place. */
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
      className='flex min-h-11 items-center gap-2 border-b border-border/60 px-[var(--page-inset,--spacing(4))] py-1.5 text-body-small'
      data-testid={testId}
    >
      {icon}
      <span className='min-w-0 flex-1'>{children}</span>
      {action}
    </div>
  );
}

export function BankLineButton({className, ...props}: ComponentProps<typeof Button>) {
  return (
    <Button variant='tonal' size='sm' className={cn('-my-1 shrink-0', className)} {...props} />
  );
}
