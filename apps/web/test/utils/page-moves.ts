import type {Page} from '@playwright/test';

type Side = 'from the right' | 'from the left';

declare global {
  interface Window {
    pageMoves?: Side[];
    stepMoves?: Side[];
    doubleMoves?: number;
  }
}

export async function recordPageMoves(page: Page) {
  await page.addInitScript(() => {
    const moves: Side[] = [];
    window.pageMoves = moves;
    const record = (target: Element) => {
      if (!target.getAnimations().length) return;
      const isFromRight = target.matches('[class*="animate-in-from-right"]');
      moves.push(isFromRight ? 'from the right' : 'from the left');
    };
    new MutationObserver((changes) => {
      const began = changes.filter(({oldValue}) => !oldValue?.includes('animate-in-from-'));
      const changed = new Set(began.map(({target}) => target as Element));
      [...changed].filter((part) => part.matches('[data-page-movement]')).forEach(record);
    }).observe(document, {subtree: true, attributeFilter: ['class'], attributeOldValue: true});
  });
  return () =>
    page.evaluate(
      () =>
        new Promise<Side[]>((done) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => done(window.pageMoves?.splice(0) ?? [])),
          );
        }),
    );
}

export async function recordStepMoves(page: Page) {
  await page.addInitScript(() => {
    window.stepMoves = [];
    document.addEventListener('animationstart', ({target}) => {
      if (!(target instanceof Element) || !target.matches('[data-step]')) return;
      const isFromRight = target.matches('[class*="animate-in-from-right"]');
      window.stepMoves!.push(isFromRight ? 'from the right' : 'from the left');
    });
  });
  return () => page.evaluate(() => window.stepMoves!.splice(0));
}

export const browserMovesPages = (page: Page, value: boolean) =>
  page.evaluate(
    (moves) =>
      Object.defineProperty(PopStateEvent.prototype, 'hasUAVisualTransition', {
        value: moves,
        configurable: true,
      }),
    value,
  );

export async function countDoubleMoves(page: Page) {
  await page.addInitScript(() => {
    window.doubleMoves = 0;
    document.addEventListener('animationstart', ({target}) => {
      if (!(target instanceof Element) || !target.matches('[data-page-movement]')) return;
      const step = target.closest('[data-step]');
      if (step?.getAnimations().length) window.doubleMoves! += 1;
    });
  });
  return () => page.evaluate(() => window.doubleMoves);
}
