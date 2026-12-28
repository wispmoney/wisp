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
  if (!writeStorage('local', KEY, next ? 'on' : null)) return false;
  hidden = next;
  listeners.forEach((listener) => listener());
  return true;
}

export function onAmountsHidden(listener: () => void) {
  subscribe(() => {
    if (hidden) listener();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const followAmountsInOtherTabs = () =>
  window.addEventListener('storage', ({key}) => {
    if (key !== KEY && key !== null) return;
    hidden = isStored();
    listeners.forEach((listener) => listener());
  });

export const useAmountsHidden = () => useSyncExternalStore(subscribe, areAmountsHidden);
