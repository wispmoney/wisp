export const PAGE_TITLE =
  'grid min-h-control content-center pt-display-top text-title text-[length:var(--text-title-fit)] text-ink outline-none';
export const TITLE_BESIDE_SIGN = 'max-wide:text-[length:var(--text-title-beside-sign)]';

const TITLE_ROOMS: Record<string, string> = {
  Transactions: '5.3em',
  Trends: '2.9em',
  Upcoming: '4.3em',
  Accounts: '3.8em',
};
export const roomInAnyFont = (title: unknown) => ({minWidth: TITLE_ROOMS[String(title)]});

export const TITLE_ROW =
  'pinned-paper top-0 z-20 flex items-center gap-2 border-b border-transparent transition-colors duration-change *:has-[+h1,+*_h1]:mr-1 data-stuck:border-rule short:top-auto';

export const PHONE_ROW =
  'flex items-center gap-x-2 bg-paper px-edge *:has-[+h1,+*_h1]:mr-1 max-md:mx-auto max-md:max-w-page max-md:min-w-0 max-md:flex-1 max-md:flex-wrap max-sm:gap-x-1 max-sm:*:has-[+h1,+*_h1]:mr-2 wide:hidden md:-mx-edge';
