import {readStorage, writeStorage} from './storage';

const KEY = 'vibration';
const PULSE_MS = 10;

let on = readStorage('local', KEY) === 'on';

export const isVibrationOn = () => on;

export const canVibrate = () =>
  typeof navigator.vibrate === 'function' && matchMedia('(pointer: coarse)').matches;

export const isMotionReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function confirmSaved() {
  if (!on || !canVibrate() || isMotionReduced()) return;
  try {
    navigator.vibrate(PULSE_MS);
  } catch {
    return;
  }
}

export function setVibration(next: boolean) {
  on = next;
  writeStorage('local', KEY, next ? 'on' : null);
  if (next) confirmSaved();
}
