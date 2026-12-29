import {type VariantProps, cva} from 'class-variance-authority';
import type * as React from 'react';

import {cn} from '@/utils/cn';

const alertVariants = cva(
  'relative grid w-full grid-cols-[0_minmax(0,1fr)] items-start gap-y-0.5 rounded-lg px-3.5 py-3 text-body has-[>svg]:grid-cols-[1rem_minmax(0,1fr)] has-[>svg]:gap-x-3 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0',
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
      className={cn(
        'col-start-2 max-w-[60ch] text-body-small text-balance wrap-anywhere text-foreground',
        className,
      )}
      {...props}
    />
  );
}

export {Alert, AlertDescription};
