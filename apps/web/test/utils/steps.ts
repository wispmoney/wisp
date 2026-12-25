import type {Locator} from '@playwright/test';

type Seen = {from: ('left' | 'right')[]; most: number};

export async function watchSteps(layer: Locator) {
  const watched = await layer.evaluateHandle((element) => {
    const seen: Seen = {from: [], most: 1};
    let last = element.querySelector('[data-step]');
    new MutationObserver(() => {
      const steps = element.querySelectorAll('[data-step]');
      seen.most = Math.max(seen.most, steps.length);
      const step = steps[steps.length - 1];
      if (!step || step === last) return;
      last = step;
      const {m41: shift} = new DOMMatrix(getComputedStyle(step).transform);
      if (shift !== 0) seen.from.push(shift < 0 ? 'left' : 'right');
    }).observe(element, {childList: true, subtree: true});
    return seen;
  });
  return () => watched.jsonValue();
}
