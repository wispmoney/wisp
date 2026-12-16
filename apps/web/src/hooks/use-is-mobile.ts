import {useSyncExternalStore} from 'react';

const MOBILE_BREAKPOINT = 768;

let mobileQuery: MediaQueryList | undefined;
const getMobileQuery = () =>
  (mobileQuery ??= matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`));

const subscribe = (onChange: () => void) => {
  const query = getMobileQuery();
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
/** Whether the screen is phone-sized now, for code outside React. */
export const isMobileScreen = () => getMobileQuery().matches;

export const useIsMobile = () => useSyncExternalStore(subscribe, isMobileScreen);
