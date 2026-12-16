import {useSyncExternalStore} from 'react';

/** The phone frame shows below `md`; this follows the same rem width, so both agree at any default text size. */
const PHONE_FRAME = window.matchMedia('(width < 48rem)');
const subscribe = (onChange: () => void) => {
  PHONE_FRAME.addEventListener('change', onChange);
  return () => PHONE_FRAME.removeEventListener('change', onChange);
};

/** Whether the page sits between the phone's title row and tab bar instead of beside the sidebar. */
export const useHasPhoneFrame = () => useSyncExternalStore(subscribe, () => PHONE_FRAME.matches);
