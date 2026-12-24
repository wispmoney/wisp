import type {LucideIcon} from 'lucide-react';
import type {ComponentProps} from 'react';

import {Badge} from '@/components/core/badge';
import {badgeCount} from '@/utils/badge-count';
import {cn} from '@/utils/cn';

export type NavBadge = {count: number | null; label: string};

export function NavItemContent({
  icon: Icon,
  label,
  badge,
  current,
}: {
  icon: LucideIcon;
  label: string;
  badge: NavBadge | null;
  current: boolean;
}) {
  return (
    <>
      <span className='relative grid shrink-0 place-items-center transition-[translate] duration-change ease-settle max-wide:translate-y-0 wide:max-roomy:hidden dock-small:translate-y-dock-icon-drop'>
        <Icon
          aria-hidden
          className={cn(
            'size-tab-glyph wide:size-nav-glyph',
            current ? 'icon-stroke-current' : 'icon-stroke',
          )}
        />
        {badge?.count != null && (
          <Badge
            aria-hidden
            tone='solid'
            size='count'
            className='absolute -top-1 left-1/2 ml-2 wide:hidden'
          >
            {badgeCount(badge.count)}
          </Badge>
        )}
      </span>
      <span
        className='max-w-full truncate max-wide:translate-y-0 max-wide:transition-[opacity,translate] max-wide:duration-press dock-small:translate-y-1 dock-small:opacity-0'
        aria-hidden={badge ? true : undefined}
      >
        {label}
      </span>
      {badge && <span className='sr-only'>{`${label}, ${badge.label}`}</span>}
      {badge?.count != null && (
        <span aria-hidden className='text-detail text-ink-quiet tabular-nums max-wide:hidden'>
          {badgeCount(badge.count)}
        </span>
      )}
      {badge?.count === null && <BankDot />}
    </>
  );
}

export function BankDot({className, ...props}: ComponentProps<'i'>) {
  return (
    <i
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full bg-negative', className)}
      {...props}
    />
  );
}
