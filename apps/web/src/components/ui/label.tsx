import * as LabelPrimitive from '@radix-ui/react-label';
import {type VariantProps, cva} from 'class-variance-authority';
import * as React from 'react';

import {cn} from '@/utils/cn';

const labelVariants = cva('peer-disabled:cursor-not-allowed peer-disabled:opacity-70', {
  variants: {
    variant: {
      default: 'text-label leading-none',
      /** A small muted name over its field. */
      field: 'text-caption text-muted-foreground',
      /** Takes the text style of where it stands, such as a row's label cell. */
      inherit: '',
    },
  },
  defaultVariants: {variant: 'default'},
});

const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> & VariantProps<typeof labelVariants>
>(({className, variant, ...props}, ref) => (
  <LabelPrimitive.Root ref={ref} className={cn(labelVariants({variant}), className)} {...props} />
));
Label.displayName = LabelPrimitive.Root.displayName;

export {Label};
