import {cn} from '@/utils/cn';

export function LineBone({className}: {className: string}) {
  return (
    <span
      className={cn(
        'block max-w-full shrink-0 rounded-full bg-surface motion-safe:animate-breathe',
        className,
      )}
    />
  );
}
