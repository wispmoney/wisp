import * as React from 'react';

import {cn} from '@/utils/cn';

const FieldError = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({className, ...props}, ref) => (
  <p ref={ref} className={cn('text-body font-medium text-destructive', className)} {...props} />
));
FieldError.displayName = 'FieldError';

export {FieldError};
