import {within} from './within';

export const startFont = (family: string) =>
  document.fonts.load(`1em "${family}"`).then(
    () => undefined,
    () => undefined,
  );

export const startFontWithin = (family: string, limitMs: number) =>
  within(limitMs, startFont(family));
