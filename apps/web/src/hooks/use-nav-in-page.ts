import {useSyncExternalStore} from 'react';

let query: MediaQueryList | undefined;
const getQuery = () => (query ??= matchMedia('(width < 1000px) and (height < 300px)'));

const subscribe = (onChange: () => void) => {
  const current = getQuery();
  current.addEventListener('change', onChange);
  return () => current.removeEventListener('change', onChange);
};

export const useNavInPage = () => useSyncExternalStore(subscribe, () => getQuery().matches);
