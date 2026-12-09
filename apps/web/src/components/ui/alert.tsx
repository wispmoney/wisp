/* eslint-disable react-refresh/only-export-components -- shadcn/ui exports the variants next to the component */
import {type VariantProps, cva} from 'class-variance-authority';
import {X} from 'lucide-react';
import type * as React from 'react';

import {Button} from '@/components/ui/button';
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

/**
 * An inline callout: a card of soft fill, tinted by its tone, with an optional leading icon, a title, a description
 * (muted under a title, full contrast on its own) and an action. It has no live-region role of its own: pass
 * `role='alert'` for a message that appears in answer to something the owner did, `role='status'` for a quieter
 * update, and nothing for a notice that is there from the start. A note the owner can close takes an `AlertDismiss`:
 * centered at its right end beside the action, in its top right corner on phones, where the action wraps below.
 */
function Alert({className, variant, ...props}: AlertProps) {
  return <div data-slot='alert' className={cn(alertVariants({variant}), className)} {...props} />;
}

function AlertTitle({className, ...props}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='alert-title'
      className={cn('col-start-2 leading-snug font-medium text-pretty wrap-anywhere', className)}
      {...props}
    />
  );
}

function AlertDescription({className, ...props}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='alert-description'
      className={cn(
        'col-start-2 max-w-[60ch] text-body-small text-pretty wrap-anywhere text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

function AlertAction({className, ...props}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='alert-action'
      className={cn(
        'col-start-2 mt-2 flex flex-wrap items-center gap-2 sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:mt-0 sm:self-center',
        className,
      )}
      {...props}
    />
  );
}

function AlertDismiss({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'children'>) {
  return (
    <Button
      data-slot='alert-dismiss'
      variant='ghost'
      size='icon'
      aria-label='Close'
      className={cn(
        'absolute max-sm:top-0.5 max-sm:right-0.5 sm:top-1/2 sm:right-2 sm:-translate-y-1/2',
        className,
      )}
      {...props}
    >
      <X aria-hidden='true' />
    </Button>
  );
}

export {Alert, AlertAction, AlertDescription, AlertDismiss, AlertTitle, alertVariants};
