import {cn} from '@/utils/cn';

/** An icon button's look, for a link that looks like one. */
export const ICON_BUTTON = cn(
  'inline-grid size-control shrink-0 cursor-pointer place-items-center rounded-round text-ink disabled:cursor-default',
  'transition-[background-color,scale,opacity] duration-press',
  'hit-area press hover-fill disabled:opacity-50',
  '[&_svg]:size-glyph [&_svg]:icon-stroke',
);
