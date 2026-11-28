import {ComponentPropsWithoutRef, ReactNode, forwardRef} from 'react';

import {
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {cn} from '@/utils/cn';

/*
 * The parts a settings item's detail sheet shares (a session, an access token): its icon on a 40px tile beside the
 * name and a status line, label-and-value rows, and one destructive action row at the foot.
 */

export function DetailHeader({
  icon,
  title,
  status,
}: {
  icon: ReactNode;
  title: string;
  status: ReactNode;
}) {
  return (
    <ResponsiveDialogHeader className='text-start'>
      <div className='flex items-center gap-3'>
        <span
          aria-hidden='true'
          className='flex size-10 shrink-0 items-center justify-center rounded-full border border-transaction-tile-border bg-transaction-tile text-transaction-tile-foreground [&>svg]:size-5'
        >
          {icon}
        </span>
        <div className='min-w-0'>
          <ResponsiveDialogTitle className='wrap-anywhere'>{title}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className='mt-0.5'>{status}</ResponsiveDialogDescription>
        </div>
      </div>
    </ResponsiveDialogHeader>
  );
}

export function DetailRows({children}: {children: ReactNode}) {
  return <dl className='divide-y border-t text-body'>{children}</dl>;
}

export function DetailRow({label, children}: {label: string; children: ReactNode}) {
  return (
    <div className='grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 py-3'>
      <dt className='text-muted-foreground'>{label}</dt>
      <dd className='text-right wrap-anywhere'>{children}</dd>
    </div>
  );
}

/** The sheet's one destructive action, a red text row like Log out in the Settings list. */
export const DetailAction = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<'button'>>(
  ({className, ...props}, ref) => (
    <button
      ref={ref}
      type='button'
      className={cn(
        '-mx-2 flex min-h-11 w-[calc(100%+--spacing(4))] touch-manipulation items-center rounded-md px-2 text-left text-body font-medium text-destructive transition-colors hover:bg-destructive-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60',
        className,
      )}
      {...props}
    />
  ),
);
DetailAction.displayName = 'DetailAction';
