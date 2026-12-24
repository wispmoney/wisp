import {useSyncExternalStore} from 'react';

import {readStorage, writeStorage} from '@/utils/storage';

export type MerchantLogoStyle = 'category' | 'brand';

const STORAGE_KEY = 'merchant-logo-style';
const listeners = new Set<() => void>();

function readStyle(): MerchantLogoStyle {
  return readStorage('local', STORAGE_KEY) === 'category' ? 'category' : 'brand';
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useMerchantLogoStyle() {
  const style = useSyncExternalStore(subscribe, readStyle);
  const setStyle = (next: MerchantLogoStyle) => {
    writeStorage('local', STORAGE_KEY, next);
    listeners.forEach((listener) => listener());
  };
  return [style, setStyle] as const;
}
