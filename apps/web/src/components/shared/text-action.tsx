import {Button, type ButtonProps} from '@/components/ui/button';
import {cn} from '@/utils/cn';

/** `atEnd` keeps a short label on its row's right edge, where a touch target is wider than the label. */
export function TextAction({className, atEnd, ...props}: ButtonProps & {atEnd?: boolean}) {
  return (
    <Button
      variant='ghost'
      size='sm'
      className={cn(
        'w-fit px-2 font-normal text-primary hover:text-primary',
        atEnd && 'justify-end',
        className,
      )}
      {...props}
    />
  );
}
