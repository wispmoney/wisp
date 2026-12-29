import {cn} from '@/utils/cn';

export const POPUP_GAP = 10;
export const TOOLTIP_GAP = 8;
export const SCREEN_EDGE_GAP = 14;

const POPOVER_FRAME = cn(
  'flex max-h-[min(var(--available-height),var(--spacing-popover-max))] max-w-[calc(100vw---spacing(7))] flex-col overflow-clip',
  'rounded-popover border border-rule bg-paper px-4.5 pt-2 pb-4 font-text text-ink shadow-lift outline-none',
  'has-data-fills:h-[min(var(--available-height),var(--spacing-popover-max))]',
  'origin-(--transform-origin) transition-[opacity,scale] duration-change ease-settle data-ending-style:scale-97 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-97 motion-safe:data-starting-style:opacity-0',
);

export const popoverFrame = ({asWideAsAnchor}: {asWideAsAnchor: boolean}) =>
  cn(POPOVER_FRAME, asWideAsAnchor ? 'w-(--anchor-width)' : 'w-popover');
