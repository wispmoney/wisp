import {type VariantProps, cva} from 'class-variance-authority';
import type * as React from 'react';

import {cn} from '@/utils/cn';

const alertVariants = cva(
  'relative grid w-full grid-cols-[0_minmax(0,1fr)] items-start gap-y-0.5 rounded-lg px-3.5 py-3 has-data-[slot=alert-dismiss]:pr-11 max-sm:has-data-[slot=alert-dismiss]:pr-12 text-body has-[>svg]:grid-cols-[1rem_minmax(0,1fr)] has-[>svg]:gap-x-3 sm:has-data-[slot=alert-action]:grid-cols-[0_minmax(0,1fr)_auto] sm:has-data-[slot=alert-action]:has-[>svg]:grid-cols-[1rem_minmax(0,1fr)_auto] [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&:not(:has(>[data-slot=alert-title]))>[data-slot=alert-description]]:text-foreground',
  {
    variants: {
      variant: {
        default: 'bg-sunk [&>svg]:text-muted-foreground',
        warning: 'bg-warning-muted [&>svg]:text-warning',
        destructive: 'bg-destructive-muted [&>svg]:text-destructive',
      },
    },
    defaultVariants: {variant: 'default'},
  },
);

type AlertProps = React.ComponentProps<'div'> & VariantProps<typeof alertVariants>;

function Alert({className, variant, ...props}: AlertProps) {
  return <div data-slot='alert' className={cn(alertVariants({variant}), className)} {...props} />;
}

function AlertDescription({className, ...props}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='alert-description'
      className={cn(
        'col-start-2 max-w-[60ch] text-body-small text-balance wrap-anywhere text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

export {Alert, AlertDescription};
