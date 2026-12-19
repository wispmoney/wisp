import {useSyncExternalStore} from 'react';

let wideQuery: MediaQueryList | undefined;
const getWideQuery = () => (wideQuery ??= matchMedia('(width >= 1000px)'));

const subscribe = (onChange: () => void) => {
  const query = getWideQuery();
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** Whether the top bar shows instead of the dock. */
export const useIsWide = () => useSyncExternalStore(subscribe, () => getWideQuery().matches);
