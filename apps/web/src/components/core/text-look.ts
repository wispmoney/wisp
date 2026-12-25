import {cn} from '@/utils/cn';

export const PRESSABLE = 'hit-area press [&_svg]:shrink-0 [&_svg]:icon-stroke';

export const TEXT_LOOK =
  'focus-inside -mx-bleed gap-link-gap rounded-focus px-bleed text-left text-link text-action underline-offset-3 [&_svg]:size-4';

export const TEXT_STATES =
  'enabled:not-aria-disabled:hover:underline disabled:text-ink-quiet aria-disabled:not-aria-busy:text-ink-quiet';

export const TEXT_VARIANT = cn(TEXT_LOOK, TEXT_STATES);

export const TEXT_ROOM = 'min-h-link';
