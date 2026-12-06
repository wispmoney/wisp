import type {Locator} from '@playwright/test';

export type RowTint = 'none' | 'hover' | 'selection' | 'selection-hover' | 'other';

const WASHES = ['hover', 'selection', 'selection-hover'] as const;

export function rowTint(element: Locator): Promise<RowTint> {
  return element.evaluate((node, washes): RowTint => {
    const style = getComputedStyle(node);
    if (style.backgroundImage === 'none') return 'none';
    // A probe beside the element resolves each wash with the same inherited colours.
    const probe = document.createElement('span');
    node.parentElement!.append(probe);
    const tint = washes.find((wash) => {
      probe.className = `wash-${wash}`;
      return getComputedStyle(probe).backgroundImage === style.backgroundImage;
    });
    probe.remove();
    return tint ?? 'other';
  }, WASHES);
}
