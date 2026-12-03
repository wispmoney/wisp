import {useSyncExternalStore} from 'react';

/**
 * Tailwind's `lg`: from here a page has room for its right rail beside the list. In rem like the widths it makes room
 * for, so a larger default font opens the rail only where they still fit.
 */
const RAIL_BREAKPOINT = '64rem';

let railQuery: MediaQueryList | undefined;
const getRailQuery = () => (railQuery ??= matchMedia(`(min-width: ${RAIL_BREAKPOINT})`));

const subscribe = (onChange: () => void) => {
  const query = getRailQuery();
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const getSnapshot = () => getRailQuery().matches;

export const useHasRail = () => useSyncExternalStore(subscribe, getSnapshot);
