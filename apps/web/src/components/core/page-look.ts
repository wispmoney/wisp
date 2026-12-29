export const PAGE_TITLE =
  'grid min-h-control content-center pt-display-top text-title text-[length:var(--text-title-fit)] text-ink outline-none';
export const TITLE_BESIDE_SIGN = 'max-wide:text-[length:var(--text-title-beside-sign)]';

const TITLE_ROOMS: Record<string, string> = {
  Transactions: '5.7em',
  Trends: '3.15em',
  Upcoming: '4.6em',
};
const BESIDE_A_BUTTON =
  '100vw - 2 * var(--spacing-edge) - var(--spacing-touch) - 2 * var(--spacing)';
export const roomInAnyFont = (title: unknown) => {
  const room = TITLE_ROOMS[String(title)];
  return room ? {minWidth: `min(${room}, ${BESIDE_A_BUTTON})`} : undefined;
};

export const TITLE_ROW =
  'pinned-paper pinned-first z-20 flex items-center gap-2 border-b border-transparent transition-colors duration-change *:has-[+h1,+*_h1]:mr-1 data-stuck:border-rule short:top-auto';

export const PHONE_ROW =
  'flex items-center gap-x-2 bg-paper px-edge *:has-[+h1,+*_h1]:mr-1 max-md:mx-auto max-md:max-w-page max-md:min-w-0 max-md:flex-1 max-md:flex-wrap max-sm:gap-x-1 max-sm:*:has-[+h1,+*_h1]:mr-2 wide:hidden md:-mx-edge';
