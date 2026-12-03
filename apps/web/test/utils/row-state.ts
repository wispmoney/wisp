import type {Locator} from '@playwright/test';

import {css} from './theme-css';

export type RowTint = 'none' | 'hover' | 'selection' | 'selection-hover' | 'other';

// The wash utilities in src/index.css by strength in percent: 4 → hover, 7 → selection, …
const WASHES = new Map(
  [
    ...css.matchAll(
      /@utility wash-([\w-]+)\s*\{\s*--wash:\s*color-mix\(in srgb, var\(--color-foreground\) (\d+)%/g,
    ),
  ].map(([, name, percent]) => [Number(percent), name as RowTint]),
);

/**
 * The row state an element shows: which wash it sits on, and whether it carries the Midnight edge
 * of a picked item. Specs assert row states through this, not through how the washes are painted.
 */
export async function rowState(element: Locator): Promise<{tint: RowTint; edge: boolean}> {
  const {image, shadow} = await element.evaluate((node) => {
    const style = getComputedStyle(node);
    return {image: style.backgroundImage, shadow: style.boxShadow};
  });
  const edge = /inset/.test(shadow);
  if (image === 'none') return {tint: 'none', edge};
  // A wash is a gradient of one translucent colour; its alpha is the first number closing a colour.
  const alpha = Number(image.match(/([\d.]+)\)/)?.[1]);
  return {tint: WASHES.get(Math.round(alpha * 100)) ?? 'other', edge};
}

export const rowTint = async (element: Locator) => (await rowState(element)).tint;
