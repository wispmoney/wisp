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

const lengthOf = ({text, cents = 0}: FigureText) => text.length - 0.75 * marks(text) - 0.3 * cents;

export const longestOf = (figures: FigureText[]) =>
  figures.reduce((longest, figure) => (lengthOf(figure) > lengthOf(longest) ? figure : longest), {
    text: '',
  });

export function smallCents(amount: number, currency: string): FigureText {
  const formatter = getCurrencyFormatter(currency);
  const decimals = formatter.resolvedOptions().maximumFractionDigits ?? 0;
  return {text: formatter.format(amount), cents: decimals};
}
