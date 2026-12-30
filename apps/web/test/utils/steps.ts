import type {Locator} from '@playwright/test';

const INNERMOST = '[data-step]:not(:has([data-step]))';

type Seen = {from: ('left' | 'right')[]; most: number};

export async function watchSteps(layer: Locator) {
  const watched = await layer.evaluateHandle((element, innermost) => {
    const seen: Seen = {from: [], most: 1};
    let last = element.querySelector(innermost);
    new MutationObserver(() => {
      const steps = element.querySelectorAll(innermost);
      seen.most = Math.max(seen.most, steps.length);
      const step = steps[steps.length - 1];
      if (!step || step === last) return;
      last = step;
      const {m41: shift} = new DOMMatrix(getComputedStyle(step).transform);
      if (shift !== 0) seen.from.push(shift < 0 ? 'left' : 'right');
    }).observe(element, {childList: true, subtree: true});
    return seen;
  }, INNERMOST);
  return () => watched.jsonValue();
}
