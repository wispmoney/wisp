import type {Page} from '@playwright/test';

import {nextFrames} from './bank-refresh';

type Placed = {what: string; frame: number; until: number; places: string[]; moved: number[]};

declare global {
  interface Window {
    __sections: Map<string, Set<string>>;
    __placed: Map<string, Placed>;
  }
}

export const recordPlaces = (page: Page) =>
  page.addInitScript(() => {
    window.__placed = new Map();
    let frame = 0;
    const look = () => {
      frame++;
      const seen = new Map<string, number>();
      for (const one of document.querySelectorAll(
        'main :is(h2, p, a, li, button), section[aria-label="Spending"] span',
      )) {
        const region = one.closest('section[aria-label]')?.getAttribute('aria-label');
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
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });

export async function placedOn(page: Page) {
  await nextFrames(page);
  return page.evaluate(() => [...window.__placed.values()]);
}

export const movedPlaces = async (page: Page) =>
  (await placedOn(page)).flatMap(({what, places}) => {
    const tops = places.map((place) => Number(place.split(',')[1]));
    return Math.max(...tops) - Math.min(...tops) > 1 ? [`${what}: ${places.join(' ')}`] : [];
  });

export async function watchSections(page: Page) {
  await page.evaluate(() => {
    window.__sections = new Map();
    const look = () => {
      document.querySelectorAll('main section[aria-label]').forEach((section, index) => {
        const {x, y, width, height} = section.getBoundingClientRect();
        const box = [x, y, width, height].map((side) => side.toFixed(1)).join(' ');
        const name = `${index} ${section.querySelector('h2')?.textContent}`;
        const key = name.replace(/ (Latest transactions|Up to .*)$/, ' transactions');
        window.__sections.set(key, (window.__sections.get(key) ?? new Set()).add(box));
      });
      requestAnimationFrame(look);
    };
    look();
  });
  return async () => {
    await nextFrames(page);
    return page.evaluate(() =>
      [...window.__sections].flatMap(([name, boxes]) =>
        boxes.size > 1 ? [`${name}: ${[...boxes].join(' → ')}`] : [],
      ),
    );
  };
}
