import {cn} from '@/utils/cn';

export const PAGE_LINK = {
  search: {settings: undefined},
  activeOptions: {explicitUndefined: true},
} as const;

export const NAV = 'dock z-35 wide:ml-nav-start wide:flex wide:h-full wide:gap-nav-gap';

export const NAV_COUNTED = 'wide:[--nav-beside:calc(var(--spacing-nav-count)+--spacing(2))]';

export const NAV_ITEM = cn(
  'relative flex min-w-0 items-center justify-center font-text text-ink-quiet',
  'transition-[color,scale,opacity] duration-press hit-area press hover:text-action',
  'max-wide:h-tab max-wide:flex-col max-wide:gap-0.5 max-wide:rounded-tab max-wide:text-tab max-wide:[--text-tab:var(--text-tab-fit)] max-wide:focus-visible:z-10 max-wide:focus-visible:after:z-10',
  'wide:h-full wide:focus-inside wide:hit-side wide:gap-2 wide:rounded-focus wide:text-nav wide:text-ink-soft',
  'aria-[current=page]:text-action max-wide:aria-[current=page]:font-current',
  'max-wide:forced-colors:aria-[current=page]:before:absolute max-wide:forced-colors:aria-[current=page]:before:inset-0 max-wide:forced-colors:aria-[current=page]:before:rounded-tab max-wide:forced-colors:aria-[current=page]:before:border max-wide:forced-colors:aria-[current=page]:before:border-forced-edge max-wide:forced-colors:aria-[current=page]:before:transition-[translate,scale] max-wide:forced-colors:aria-[current=page]:before:duration-change max-wide:forced-colors:aria-[current=page]:before:ease-settle dock-small:forced-colors:aria-[current=page]:before:translate-y-dock-drop dock-small:forced-colors:aria-[current=page]:before:scale-y-(--dock-small)',
  'wide:aria-[current=page]:before:absolute wide:aria-[current=page]:before:left-0 wide:aria-[current=page]:before:right-(--nav-beside,0px) wide:aria-[current=page]:before:-bottom-px wide:aria-[current=page]:before:h-0.5 wide:aria-[current=page]:before:rounded-xs wide:aria-[current=page]:before:bg-action wide:forced-colors:aria-[current=page]:before:h-1 wide:forced-colors:aria-[current=page]:before:bg-forced-edge',
);
