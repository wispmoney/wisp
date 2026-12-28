import type {Page} from '@playwright/test';

type Side = 'from the right' | 'from the left';

declare global {
  interface Window {
    pageMoves?: Side[];
  }
}

export async function recordPageMoves(page: Page) {
  await page.addInitScript(() => {
    const moves: Side[] = [];
    window.pageMoves = moves;
    document.addEventListener('animationstart', ({target}) => {
      if (!(target instanceof Element) || !target.matches('[data-page-movement]')) return;
      const {m41} = new DOMMatrix(getComputedStyle(target).transform);
      moves.push(m41 > 0 ? 'from the right' : 'from the left');
    });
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
