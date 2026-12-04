// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import {BANK_TRANSACTION_CATEGORIES, TAG_COLORS, type TagColor} from '@wisp/contracts';

import {BANK_TRANSACTION_CATEGORY_META} from '../../src/features/banking/utils/bank-transaction-category-meta';
import {TAG_COLOR_META} from '../../src/features/banking/utils/tag-color-meta';
import {type Theme, resolve} from '../utils/theme-css';

const CATEGORIES = BANK_TRANSACTION_CATEGORIES.filter((category) => category !== 'NEEDS_REVIEW');

function resolveVariable(color: string, theme: Theme) {
  const reference = color.match(/^var\((--[\w-]+)\)$/);
  if (!reference) throw new Error(`${color} names no colour variable`);
  return resolve(reference[1], theme);
}
const tagColour = (color: TagColor, theme: Theme) =>
  resolveVariable(TAG_COLOR_META[color].color, theme);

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

/** Two tags' dots side by side on a row read as two colours. */
const MIN_BETWEEN_TAGS = 0.085;
/** A tag dot never passes for a category tile: lighter and softer in light, a step darker in dark. */
const MIN_FROM_CATEGORIES: Record<Theme, number> = {light: 0.17, dark: 0.065};

for (const theme of ['light', 'dark'] as const) {
  test(`every tag colour is clearly apart from every other tag colour and every category colour in the ${theme} theme`, () => {
    const close = TAG_COLORS.flatMap((a, i) => [
      ...TAG_COLORS.slice(i + 1)
        .filter((b) => difference(tagColour(a, theme), tagColour(b, theme)) < MIN_BETWEEN_TAGS)
        .map((b) => `${a} and ${b}`),
      ...CATEGORIES.filter(
        (category) =>
          difference(
            tagColour(a, theme),
            resolveVariable(BANK_TRANSACTION_CATEGORY_META[category].color, theme),
          ) < MIN_FROM_CATEGORIES[theme],
      ).map((category) => `${a} and ${category}`),
    ]);

    expect(close).toEqual([]);
  });
}

test('every tag colour has a dark value of its own and a label', () => {
  const same = TAG_COLORS.filter((color) => tagColour(color, 'light') === tagColour(color, 'dark'));
  const labels = new Set(TAG_COLORS.map((color) => TAG_COLOR_META[color].label));

  expect(same).toEqual([]);
  expect(labels.size).toBe(TAG_COLORS.length);
});
