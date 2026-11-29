import {ComponentPropsWithoutRef, ReactNode, forwardRef} from 'react';

import {Button} from '@/components/ui/button';
import {
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {cn} from '@/utils/cn';

/*
 * The parts a settings item's detail sheet shares (a session, an access token): its icon on a 40px tile beside the
 * name and a status line, label-and-value rows, and one destructive action in the footer.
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

/**
 * The sheet's one destructive action, a footer button: across the drawer on phones, on the right of a dialog. Outlined
 * with red text, quieter than a confirmation's solid red, since the sheet is about the item.
 */
export const DetailAction = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<'button'>>(
  ({className, ...props}, ref) => (
    <Button
      ref={ref}
      variant='outline'
      className={cn(
        'text-destructive hover:bg-destructive-muted hover:text-destructive max-md:h-11',
        className,
      )}
      {...props}
    />
  ),
);
DetailAction.displayName = 'DetailAction';
