import {Button, type ButtonProps} from '@/components/ui/button';
import {cn} from '@/utils/cn';

export function TextAction({className, ...props}: ButtonProps) {
  return (
    <Button
      variant='ghost'
      size='sm'
      className={cn('w-fit px-2 font-normal text-primary hover:text-primary', className)}
      {...props}
    />
  );
}
