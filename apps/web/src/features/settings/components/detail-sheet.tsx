import {ReactNode} from 'react';

import {
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';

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
          className='flex size-10 shrink-0 items-center justify-center rounded-full border transaction-tile [&>svg]:size-5'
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
