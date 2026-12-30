import {BANK_TRANSACTION_CATEGORIES} from '@wisp/contracts';
import {
  ChartColumn,
  House,
  Landmark,
  Plus,
  ReceiptText,
  Repeat,
  Settings,
  Target,
} from 'lucide-react';
import {expect, test} from 'vitest';

import {BANK_TRANSACTION_CATEGORY_META} from '../../src/features/banking/utils/bank-transaction-category-meta';
import {type Theme, designColour, oklab} from '../utils/theme-css';

const CATEGORIES = BANK_TRANSACTION_CATEGORIES.filter((category) => category !== 'NEEDS_REVIEW');

function colourOf(category: (typeof CATEGORIES)[number], theme: Theme) {
  const reference =
    BANK_TRANSACTION_CATEGORY_META[category].color?.match(/^var\(--color-([\w-]+)\)$/);
  if (!reference) throw new Error(`${category} names no colour variable`);
  return designColour(reference[1], {theme, wide: false});
}

const difference = (a: string, b: string) => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));
const MIN_DIFFERENCE = 0.04;

for (const theme of ['light', 'dark'] as const) {
  test(`every category has its own colour, clearly apart from every other's, in the ${theme} theme`, () => {
    const close = CATEGORIES.flatMap((a, i) =>
      CATEGORIES.slice(i + 1)
        .filter((b) => difference(colourOf(a, theme), colourOf(b, theme)) < MIN_DIFFERENCE)
        .map((b) => `${a} and ${b}`),
    );

    expect(close).toEqual([]);
  });
}

test('every category has a dark value of its own', () => {
  const same = CATEGORIES.filter(
    (category) => colourOf(category, 'light') === colourOf(category, 'dark'),
  );

  expect(same).toEqual([]);
});

test('every category has its own icon and label', () => {
  const icons = new Set(
    CATEGORIES.map((category) => BANK_TRANSACTION_CATEGORY_META[category].icon),
  );
  const labels = CATEGORIES.map((category) => BANK_TRANSACTION_CATEGORY_META[category].label);

  expect(icons.size).toBe(CATEGORIES.length);
  const navigation = new Set([
    House,
    ReceiptText,
    ChartColumn,
    Landmark,
    Repeat,
    Target,
    Settings,
    Plus,
  ]);
  expect(
    CATEGORIES.filter((category) => navigation.has(BANK_TRANSACTION_CATEGORY_META[category].icon)),
  ).toEqual([]);
  expect(labels.every((label) => label.length > 0)).toBe(true);
});
