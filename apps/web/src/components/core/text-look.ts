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

export const LIST_LOOK = cn(QUIET, 'py-1 text-copy text-pretty wrap-anywhere text-ink-soft');

export const TEXT_STATES =
  'enabled:not-aria-disabled:hover:underline disabled:text-ink-quiet aria-disabled:not-aria-busy:text-ink-quiet';

export const TEXT_VARIANT = cn(TEXT_LOOK, TEXT_STATES);

const BAR_LOOK =
  'focus-inside -mx-1.5 rounded-focus px-1.5 py-1.5 text-[length:inherit] leading-[inherit] [--press-opacity:var(--press-opacity-readable)]';
export const BAR_LINK = cn(
  BAR_LOOK,
  'hit-words [font-weight:var(--text-link--font-weight)] text-action underline decoration-action/25 underline-offset-3 hover:decoration-action',
);
export const BAR_BUTTON = cn(
  BAR_LOOK,
  '[font-weight:inherit] tracking-[inherit] text-ink-soft underline-offset-3 [&_svg]:size-4',
  TEXT_STATES,
);

export const TEXT_ROOM = 'min-h-link';

export const IN_SENTENCE =
  'text-[length:inherit] tracking-[inherit] [font-weight:var(--text-link--font-weight)]';
