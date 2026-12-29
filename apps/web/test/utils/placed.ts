import {type Page, expect} from '@playwright/test';

import {nextFrames} from './bank-refresh';

type Placed = {what: string; frame: number; until: number; places: string[]; moved: number[]};

declare global {
  interface Window {
    __placed: Map<string, Placed>;
    __standing: Set<string>;
  }
}

export const recordPlaces = (page: Page, {outsideRegions = false, grey = false} = {}) =>
  page.addInitScript(
    ([isAnywhere, isGreyToo]) => {
      window.__placed = new Map();
      let frame = 0;
      const look = () => {
        frame++;
        const seen = new Map<string, number>();
        for (const one of document.querySelectorAll(
          'main :is(h2, p, a, li, button), section[aria-label="Spending"] span',
        )) {
          const region =
            one.closest('section[aria-label]')?.getAttribute('aria-label') ??
            (isAnywhere ? 'Page' : undefined);
          if (
            !region ||
            !one.checkVisibility({visibilityProperty: true}) ||
            one.closest('[aria-hidden="true"]')
          )
            continue;
          if (one.localName === 'p' && !one.textContent.trim()) continue;
          const hasOwnText = [...one.childNodes].some(({nodeType}) => nodeType === Node.TEXT_NODE);
          if (
            one.localName === 'span' &&
            !(hasOwnText && /^(Income|Left over)/.test(one.textContent))
          )
            continue;
          const name = `${region}: ${one.localName} ${one.textContent}`;
          const nth = (seen.get(name) ?? 0) + 1;
          seen.set(name, nth);
          const what = nth === 1 ? name : `${name} (${nth})`;
          note(what, one);
        }
        if (isGreyToo)
          for (const one of document.querySelectorAll(
            'main :is([data-bones], section[data-opener-part])',
          ))
            note(
              `section ${one.getAttribute('data-bones') ?? one.getAttribute('data-opener-part')}`,
              one,
            );
        requestAnimationFrame(look);
      };
      const note = (what: string, one: Element) => {
        const {x, y} = one.getBoundingClientRect();
        const place = `${Math.round(x)},${Math.round(y)}`;
        const known = window.__placed.get(what) ?? {
          what,
          frame,
          until: frame,
          places: [],
          moved: [],
        };
        known.until = frame;
        if (!known.places.includes(place)) {
          if (known.places.length > 0) known.moved.push(frame);
          known.places.push(place);
        }
        window.__placed.set(what, known);
      };
      requestAnimationFrame(look);
    },
    [outsideRegions, grey],
  );

export async function pinOnArrival(page: Page, heading: string) {
  const list = await page.evaluateHandle((text) => {
    const arrived = new Promise<{pin: string; firstSeenAt: number}>((resolve) => {
      new MutationObserver((_, observer) => {
        const found = [...document.querySelectorAll('main h2')].find(
          ({textContent}) => textContent === text,
        );
        if (!found) return;
        observer.disconnect();
        const pin = getComputedStyle(found.closest('header')!).top;
        requestAnimationFrame(() => resolve({pin, firstSeenAt: found.getBoundingClientRect().y}));
      }).observe(document.body, {childList: true, subtree: true});
    });
    return {arrived};
  }, heading);
  return () => list.evaluate(({arrived}) => arrived);
}

export async function placedOn(page: Page) {
  await nextFrames(page);
  const placed = await page.evaluate(() => [...window.__placed.values()]);
  expect(placed, 'the parts recorded on the page').not.toEqual([]);
  return placed;
}

const movedBy = ({places}: Placed) => {
  const tops = places.map((place) => Number(place.split(',')[1]));
  return Math.max(...tops) - Math.min(...tops);
};
const hasMoved = (one: Placed) => movedBy(one) > 1;
const written = ({what, places}: Placed) => `${what}: ${places.join(' ')}`;

export const movedPlaces = async (page: Page) =>
  (await placedOn(page)).filter(hasMoved).map(written);

export const markStanding = (page: Page) =>
  page.evaluate(() => {
    window.__standing = new Set(window.__placed.keys());
  });

export async function movedSinceMarked(page: Page) {
  const moved = (await placedOn(page)).filter(hasMoved);
  const standing = await page.evaluate(() => [...window.__standing]);
  const isStanding = ({what}: Placed) => standing.includes(what);
  const steps = moved.filter(isStanding).map(movedBy);
  return {
    apart: steps.length > 0 ? Math.max(...steps) - Math.min(...steps) : 0,
    others: moved.filter((one) => !isStanding(one)).map(written),
  };
}
