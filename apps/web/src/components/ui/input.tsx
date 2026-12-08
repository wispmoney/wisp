import type {VariantProps} from 'class-variance-authority';
import * as React from 'react';

import {cn} from '@/utils/cn';

import {fieldVariants} from './field';

const Input = React.forwardRef<
  HTMLInputElement,
  React.ComponentProps<'input'> & VariantProps<typeof fieldVariants>
>(({className, type, variant, ...props}, ref) => {
  return (
    <input
      type={type}
      className={cn(
        fieldVariants({variant}),
        'flex h-8 py-1 text-base file:border-0 file:bg-transparent file:text-body-small file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-body',
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Input.displayName = 'Input';

export {Input};
