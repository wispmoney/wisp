import {useSyncExternalStore} from 'react';

const WIDE = '(width >= 1000px)';

const LOW_AND_WIDE = `${WIDE} and (height < 600px)`;

const watch = (window: string) => (change: () => void) => {
  const query = matchMedia(window);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
};
const watchWide = watch(WIDE);
const watchLowAndWide = watch(LOW_AND_WIDE);

export function useWide() {
  return useSyncExternalStore(
    watchWide,
    () => matchMedia(WIDE).matches,
    () => false,
  );
}

export function useLowAndWide() {
  return useSyncExternalStore(watchLowAndWide, () => matchMedia(LOW_AND_WIDE).matches);
}
