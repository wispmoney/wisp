import {useSyncExternalStore} from 'react';

import {readStorage, writeStorage} from './storage';

const KEY = 'wisp-hide-amounts';
const isStored = () => readStorage('local', KEY) === 'on';

let hidden = isStored();
const listeners = new Set<() => void>();

export const areAmountsHidden = () => hidden;

export const unlessHidden = <Words>(withAmount: Words, without: Words) =>
  hidden ? without : withAmount;

export const HIDDEN_DIGITS = '••••';
export const HIDDEN_AMOUNT = 'amount hidden';

export const spokenAmount = (amount: string) => unlessHidden(amount, HIDDEN_AMOUNT);

export function hideAmounts(next: boolean) {
  hidden = next;
  writeStorage('local', KEY, next ? 'on' : null);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = ({key}: StorageEvent) => {
    if (key !== KEY && key !== null) return;
    hidden = isStored();
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export const useAmountsHidden = () => useSyncExternalStore(subscribe, areAmountsHidden);
