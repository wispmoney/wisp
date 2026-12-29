import {cn} from '@/utils/cn';

export const PRESSABLE = 'hit-area press [&_svg]:shrink-0 [&_svg]:icon-stroke';

export const TEXT_LOOK =
  'hit-text focus-inside -mx-bleed gap-link-gap rounded-focus px-bleed text-left text-link text-action underline-offset-3 [&_svg]:size-4';

const QUIET = 'focus-inside min-h-link rounded-focus hit-side hover:text-action';

export const QUIET_LOOK = cn(
  QUIET,
  'text-link text-ink-quiet underline-offset-8',
  'aria-[current=page]:text-ink aria-[current=page]:underline aria-[current=page]:decoration-action aria-[current=page]:decoration-2',
);

export const NOTE_LOOK =
  'rounded-focus hit-side text-ink-quiet underline-offset-3 hover:text-ink hover:underline active:text-ink';

export const LIST_LOOK = cn(QUIET, 'py-1 text-copy text-balance wrap-anywhere text-ink-soft');

export const TEXT_STATES =
  'enabled:not-aria-disabled:hover:underline disabled:text-ink-quiet aria-disabled:not-aria-busy:text-ink-quiet';

export const TEXT_VARIANT = cn(TEXT_LOOK, TEXT_STATES);

export const TEXT_ROOM = 'min-h-link';

export const IN_SENTENCE =
  'text-[length:inherit] tracking-[inherit] [font-weight:var(--text-link--font-weight)]';

export const HOLDS_FOCUS = 'rounded-focus focus-ring focus-outside';
