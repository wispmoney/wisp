import {useSyncExternalStore} from 'react';

const WIDE = '(width >= 1000px)';

function subscribe(change: () => void) {
  const query = matchMedia(WIDE);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

export function useWide() {
  return useSyncExternalStore(subscribe, () => matchMedia(WIDE).matches);
}
