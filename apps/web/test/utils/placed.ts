import type {Page} from '@playwright/test';

import {home} from '../fixtures';
import {holdRequests} from './api-mocks';

export async function staggerHome(page: Page, answers: [string, number][]) {
  const state = {pending: 0};
  const releases: (() => void)[] = [];
  for (const [url, delay] of answers)
    releases.push(
      await holdRequests(page, url, {
        then: async (route) => {
          state.pending++;
          await new Promise((resolve) => setTimeout(resolve, delay));
          await route.fallback();
          state.pending--;
        },
      }),
    );
  return {state, release: () => releases.forEach((release) => release())};
}

export const setTextSize = (page: Page, text: string) =>
  page.addInitScript((size) => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = size;
    });
  }, text);

type Placed = {what: string; frame: number; until: number; places: string[]; moved: number[]};

declare global {
  interface Window {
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
        'main :is(h2, a, li, button), section[aria-label="Spending"] span',
      )) {
        const region = one.closest('section[aria-label]')?.getAttribute('aria-label');
        if (
          !region ||
          !one.checkVisibility({visibilityProperty: true}) ||
          one.closest('[aria-hidden="true"]')
        )
          continue;
        if (one.localName === 'span' && !/^(Income|Left over)/.test(one.textContent)) continue;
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

export const movedPlaces = (page: Page) =>
  page.evaluate(() =>
    [...window.__placed.values()].flatMap(({what, places}) => {
      const tops = places.map((place) => Number(place.split(',')[1]));
      return Math.max(...tops) - Math.min(...tops) > 1 ? [`${what}: ${places.join(' ')}`] : [];
    }),
  );

export const placedOn = (page: Page) => page.evaluate(() => [...window.__placed.values()]);

export async function onlyMainAccount(page: Page) {
  const account = home(page).balance.getByRole('listitem').getByRole('link');
  const link = new URL((await account.getAttribute('href'))!, page.url());
  return `/?accounts=${encodeURIComponent(JSON.stringify([link.searchParams.get('accountId')]))}`;
}
