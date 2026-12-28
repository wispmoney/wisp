import {cn} from '@/utils/cn';

export const PROFILE = cn(
  'grid size-avatar shrink-0 place-items-center rounded-full bg-tint font-text text-avatar text-action',
  'hit-area press transition-[scale,opacity] duration-press max-wide:border-3 max-wide:border-paper max-wide:focus-inside max-wide:[--hit-border:3px]',
  'aria-[current=page]:bg-action aria-[current=page]:text-on-action',
);

export const PROFILE_MARK =
  'absolute inset-x-0 -bottom-[calc((var(--spacing-mast)-var(--spacing-avatar))/2+1px)] hidden h-0.5 rounded-xs bg-action wide:in-aria-[current=page]:block forced-colors:h-1 forced-colors:bg-forced-edge';

export const PROFILE_INITIAL =
  'grid size-avatar shrink-0 place-items-center rounded-full bg-tint font-text text-avatar text-action';

export const initialOf = (email: string) => email.charAt(0).toUpperCase();
