import {Check, Minus} from 'lucide-react';

import {cn} from '@/utils/cn';

type FilterCheckIndicatorProps = {
  isSelected: boolean;
  isMixed?: boolean;
  className?: string;
};

export function FilterCheckIndicator({
  isSelected,
  isMixed = false,
  className = 'mr-2',
}: FilterCheckIndicatorProps) {
  return (
    <div
      className={cn(
        'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary max-md:size-5',
        className,
        isSelected || isMixed
          ? 'bg-primary text-primary-foreground'
          : 'opacity-50 [&_svg]:invisible',
      )}
    >
      {isMixed ? (
        <Minus className='size-3 max-md:size-3.5' strokeWidth={3} />
      ) : (
        <Check className='size-3 max-md:size-3.5' strokeWidth={3} />
      )}
    </div>
  );
}
