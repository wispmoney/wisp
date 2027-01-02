import {useSyncExternalStore} from 'react';

let query: MediaQueryList | undefined;
const getQuery = () => (query ??= matchMedia('(height < 300px)'));

const subscribe = (onChange: () => void) => {
  const current = getQuery();
  current.addEventListener('change', onChange);
  return () => current.removeEventListener('change', onChange);
};

export const useIsShort = () => useSyncExternalStore(subscribe, () => getQuery().matches);
