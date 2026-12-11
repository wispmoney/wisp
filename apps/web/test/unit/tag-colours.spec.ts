// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import {BANK_TRANSACTION_CATEGORIES, TAG_COLORS, type TagColor} from '@wisp/contracts';

import {BANK_TRANSACTION_CATEGORY_META} from '../../src/features/banking/utils/bank-transaction-category-meta';
import {TAG_COLOR_META} from '../../src/features/banking/utils/tag-color-meta';
import {type Theme, oklab, resolve} from '../utils/theme-css';

const CATEGORIES = BANK_TRANSACTION_CATEGORIES.filter((category) => category !== 'NEEDS_REVIEW');

function resolveVariable(color: string, theme: Theme) {
  const reference = color.match(/^var\((--[\w-]+)\)$/);
  if (!reference) throw new Error(`${color} names no colour variable`);
  return resolve(reference[1], theme);
}
const tagColour = (color: TagColor, theme: Theme) =>
  resolveVariable(TAG_COLOR_META[color].color, theme);

const difference = (a: string, b: string) => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));

/** Two tags' dots side by side on a row read as two colours. */
const MIN_BETWEEN_TAGS = 0.085;
/** A tag dot never passes for a category tile: lighter and softer in light, a step darker in dark. In light the limit
 *  is lower because the dot's shape already sets it apart from an icon on a tile, and tags sit lighter (OKLab
 *  lightness about 0.68 against the categories' 0.55); the closest pair is about 0.10. */
const MIN_FROM_CATEGORIES: Record<Theme, number> = {light: 0.1, dark: 0.065};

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
