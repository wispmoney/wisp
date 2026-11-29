import {useSyncExternalStore} from 'react';

/** `category`: logos drawn in their category's colour on its tile. `brand`: the logos' own colours. */
export type MerchantLogoStyle = 'category' | 'brand';

const STORAGE_KEY = 'merchant-logo-style';
const listeners = new Set<() => void>();

function readStyle(): MerchantLogoStyle {
  return localStorage.getItem(STORAGE_KEY) === 'brand' ? 'brand' : 'category';
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab's choice arrives as a storage event.
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** How merchant logos look on this device, kept like the theme; every tile follows a change at once. */
export function useMerchantLogoStyle() {
  const style = useSyncExternalStore(subscribe, readStyle);
  const setStyle = (next: MerchantLogoStyle) => {
    localStorage.setItem(STORAGE_KEY, next);
    listeners.forEach((listener) => listener());
  };
  return [style, setStyle] as const;
}
