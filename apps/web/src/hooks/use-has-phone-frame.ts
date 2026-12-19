import {useSyncExternalStore} from 'react';

const PHONE_FRAME = window.matchMedia('(width < 48rem)');
const subscribe = (onChange: () => void) => {
  PHONE_FRAME.addEventListener('change', onChange);
  return () => PHONE_FRAME.removeEventListener('change', onChange);
};

export const useHasPhoneFrame = () => useSyncExternalStore(subscribe, () => PHONE_FRAME.matches);
