import {cn} from '@/utils/cn';

export const PRESSABLE = 'hit-area press [&_svg]:shrink-0 [&_svg]:icon-stroke';

export const TEXT_LOOK =
  'focus-inside -mx-bleed min-h-link gap-link-gap rounded-focus px-bleed text-left text-link text-action underline-offset-3 [&_svg]:size-4';

export const QUIET_LOOK =
  'focus-inside min-h-link rounded-focus text-link text-ink-quiet hit-side hover:text-action';

export const TEXT_STATES =
  'enabled:not-aria-disabled:hover:underline disabled:text-ink-quiet aria-disabled:not-aria-busy:text-ink-quiet';

export const TEXT_VARIANT = cn(TEXT_LOOK, TEXT_STATES);
