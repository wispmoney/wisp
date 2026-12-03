import type {Locator} from '@playwright/test';

export type RowTint = 'none' | 'hover' | 'selection' | 'selection-hover' | 'other';

const WASHES = ['hover', 'selection', 'selection-hover'] as const;

/**
 * The row state an element shows: which wash it sits on, and whether it carries the Midnight edge
 * of a picked item. Specs assert row states through this, not through how the washes are painted.
 */
export function rowState(element: Locator): Promise<{tint: RowTint; edge: boolean}> {
  return element.evaluate((node, washes) => {
    const style = getComputedStyle(node);
    const edge = /inset/.test(style.boxShadow);
    if (style.backgroundImage === 'none') return {tint: 'none' as RowTint, edge};
    // A probe beside the element resolves each wash with the same inherited colours.
    const probe = document.createElement('span');
    node.parentElement!.append(probe);
    const tint = washes.find((wash) => {
      probe.className = `wash-${wash}`;
      return getComputedStyle(probe).backgroundImage === style.backgroundImage;
    });
    probe.remove();
    return {tint: (tint ?? 'other') as RowTint, edge};
  }, WASHES);
}

export const rowTint = async (element: Locator) => (await rowState(element)).tint;
