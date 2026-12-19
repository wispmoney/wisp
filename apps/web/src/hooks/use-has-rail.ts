import {useSyncExternalStore} from 'react';

// Tailwind: the `lg` breakpoint is 64rem.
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
