import {TAG_COLORS, type TagColor} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {TAG_COLOR_META} from '../../src/features/banking/utils/tag-color-meta';
import {type Theme, designColour, oklab} from '../utils/theme-css';

function resolveVariable(color: string, theme: Theme) {
  const reference = color.match(/^var\(--color-([\w-]+)\)$/);
  if (!reference) throw new Error(`${color} names no colour variable`);
  return designColour(reference[1], {theme, wide: false});
}
const tagColour = (color: TagColor, theme: Theme) =>
  resolveVariable(TAG_COLOR_META[color].color, theme);

const difference = (a: string, b: string) => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));

const MIN_BETWEEN_TAGS = 0.085;

for (const theme of ['light', 'dark'] as const) {
  test(`every tag colour is clearly apart from every other tag colour in the ${theme} theme`, () => {
    const close = TAG_COLORS.flatMap((a, i) =>
      TAG_COLORS.slice(i + 1)
        .filter((b) => difference(tagColour(a, theme), tagColour(b, theme)) < MIN_BETWEEN_TAGS)
        .map((b) => `${a} and ${b}`),
    );

    expect(close).toEqual([]);
  });
}

test('every tag colour has a dark value of its own and a label', () => {
  const same = TAG_COLORS.filter((color) => tagColour(color, 'light') === tagColour(color, 'dark'));
  const labels = new Set(TAG_COLORS.map((color) => TAG_COLOR_META[color].label));

  expect(same).toEqual([]);
  expect(labels.size).toBe(TAG_COLORS.length);
});
