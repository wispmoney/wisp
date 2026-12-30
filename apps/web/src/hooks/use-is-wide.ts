import {useSyncExternalStore} from 'react';

let wideQuery: MediaQueryList | undefined;
const getWideQuery = () => (wideQuery ??= matchMedia('(width >= 1000px)'));

const subscribe = (onChange: () => void) => {
  const query = getWideQuery();
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export const isWide = () => getWideQuery().matches;

export const useIsWide = () => useSyncExternalStore(subscribe, isWide);
