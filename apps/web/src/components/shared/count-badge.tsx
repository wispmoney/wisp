import {badgeCount} from '@/utils/badge-count';
import {cn} from '@/utils/cn';

/** A count on the control it belongs to. Hidden from assistive technology: the control's name says the count. */
export function CountBadge({count, className}: {count: number; className?: string}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'grid h-4.5 min-w-4.5 shrink-0 place-items-center rounded-full bg-primary px-1 numeric text-caption font-semibold text-primary-foreground',
        className,
      )}
    >
      {badgeCount(count)}
    </span>
  );
}
