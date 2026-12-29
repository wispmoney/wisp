import {useSyncExternalStore} from 'react';

let query: MediaQueryList | undefined;
const getQuery = () => (query ??= matchMedia('(width < 48rem)'));

const subscribe = (onChange: () => void) => {
  const current = getQuery();
  current.addEventListener('change', onChange);
  return () => current.removeEventListener('change', onChange);
};

export const useHasPhoneFrame = () => useSyncExternalStore(subscribe, () => getQuery().matches);
