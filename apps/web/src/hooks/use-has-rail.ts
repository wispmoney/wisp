import {useSyncExternalStore} from 'react';

/** Tailwind's `lg`. */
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
