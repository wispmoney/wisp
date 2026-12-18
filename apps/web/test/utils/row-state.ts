import type {Locator} from '@playwright/test';

export type RowTint = 'none' | 'hover' | 'selection' | 'selection-hover' | 'other';

const WASHES = ['hover', 'selection', 'selection-hover'] as const;

export function rowTint(element: Locator): Promise<RowTint> {
  return element.evaluate((node, washes): RowTint => {
    const style = getComputedStyle(node);
    if (style.backgroundImage === 'none') return 'none';
    // Set inline: Tailwind only generates a wash class it finds written out somewhere in the repo.
    const probe = document.createElement('span');
    node.parentElement!.append(probe);
    const tint = washes.find((wash) => {
      const colour = `color-mix(in srgb, var(--color-foreground) var(--wash-${wash}-strength), transparent)`;
      probe.style.backgroundImage = `linear-gradient(${colour}, ${colour})`;
      return getComputedStyle(probe).backgroundImage === style.backgroundImage;
    });
    probe.remove();
    return tint ?? 'other';
  }, WASHES);
}
