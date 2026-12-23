import type {CSSProperties} from 'react';

import {getCurrencyFormatter} from './format-currency';

export type FigureText = {text: string; cents?: number};

const count = (text: string, kind: RegExp) => text.match(kind)?.length ?? 0;
const letters = (text: string) => count(text, /\p{L}/gu);
const marks = (text: string) => count(text, /[,.\s]/g);

export const measured = ({text, cents = 0}: FigureText) =>
  ({
    '--figure-length': text.length,
    '--figure-letters': letters(text),
    '--figure-marks': marks(text),
    '--figure-cents': cents,
  }) as CSSProperties;

export const WIDTH = {digit: 0.68, mark: 0.16, letter: 0.7, centsScale: 0.68};

const widthOf = ({text, cents = 0}: FigureText) => {
  const digits = text.length - marks(text) - letters(text) - cents * (1 - WIDTH.centsScale);
  return digits * WIDTH.digit + marks(text) * WIDTH.mark + letters(text) * WIDTH.letter;
};

export const longestOf = (figures: FigureText[]) =>
  figures.reduce((longest, figure) => (widthOf(figure) > widthOf(longest) ? figure : longest), {
    text: '',
  });

export function smallCents(amount: number, currency: string): FigureText {
  const formatter = getCurrencyFormatter(currency);
  const decimals = formatter.resolvedOptions().maximumFractionDigits ?? 0;
  return {text: formatter.format(amount), cents: decimals};
}
