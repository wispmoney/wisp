// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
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

import {BANK_TRANSACTION_CATEGORY_META} from '../../src/features/banking/utils/bank-transaction-category-meta';
import {resolve} from '../utils/theme-css';

/** To check is a state, not a category: it stays muted, so it has no colour of its own. */
const CATEGORIES = BANK_TRANSACTION_CATEGORIES.filter((category) => category !== 'NEEDS_REVIEW');

/** The colour a category reads in one theme, through the `var()` its entry names. */
function colourOf(category: (typeof CATEGORIES)[number], theme: 'light' | 'dark') {
  const reference = BANK_TRANSACTION_CATEGORY_META[category].color.match(/^var\((--[\w-]+)\)$/);
  if (!reference) throw new Error(`${category} names no colour variable`);
  return resolve(reference[1], theme);
}

/** A colour in OKLab, where the straight distance between two colours follows how different they look. */
function oklab(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [l, m, s] = [
    0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
    0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
    0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
  ].map(Math.cbrt);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const difference = (a: string, b: string) => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));
/** How far apart any two categories' colours are at least: clearly two colours side by side in a chart. */
const MIN_DIFFERENCE = 0.04;

for (const theme of ['light', 'dark'] as const) {
  test(`every category's colour is clearly apart from every other's in the ${theme} theme`, () => {
    const close = CATEGORIES.flatMap((a, i) =>
      CATEGORIES.slice(i + 1)
        .filter((b) => difference(colourOf(a, theme), colourOf(b, theme)) < MIN_DIFFERENCE)
        .map((b) => `${a} and ${b}`),
    );

    expect(close).toEqual([]);
  });

  test(`every category has its own colour in the ${theme} theme`, () => {
    const byColour = new Map<string, string[]>();
    for (const category of CATEGORIES) {
      const colour = colourOf(category, theme);
      byColour.set(colour, [...(byColour.get(colour) ?? []), category]);
    }
    const shared = [...byColour.values()]
      .filter((group) => group.length > 1)
      .map((group) => group.join(' and '));

    expect(shared).toEqual([]);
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
  // The navigation's icons name places in the app, so no category borrows one.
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
