import AxeBuilder from '@axe-core/playwright';
import {type Page, devices, expect, test} from '@playwright/test';

import {FAILED, hintIn, openHomepage, whenReady} from './preview-page';

const {defaultBrowserType: _, ...PHONE} = devices['Pixel 7'];
const START = '**/preview/assets/start-*.js';
const INSIDE = '[data-page-scroller]';

const pageTop = (page: Page) => page.evaluate(() => Math.round(scrollY));
const insideTop = (page: Page) =>
  page
    .frames()[1]!
    .locator(INSIDE)
    .evaluate((scroller) => Math.round(scroller.scrollTop));

async function middleOf(page: Page) {
  const {x, y, width, height} = (await page.locator('[data-app-preview]').boundingBox())!;
  return {x: x + width / 2, y: y + height / 2};
}

const scrollingStopped = (page: Page) =>
  page.evaluate(async () => {
    for (let still = 0, last = scrollY; still < 15; last = scrollY) {
      await new Promise(requestAnimationFrame);
      still = scrollY === last ? still + 1 : 0;
    }
  });

function holdStart(page: Page) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  return page
    .route(START, async (route) => {
      await held;
      await route.continue();
    })
    .then(() => letGo);
}

test('a wheel scrolls the page until the visitor presses the preview, and again after Escape or a press outside', async ({
  page,
}) => {
  const {place, frame} = await openHomepage(page);
  await whenReady(page);
  await place.evaluate((element) => element.scrollIntoView({block: 'center'}));
  const {x, y} = await middleOf(page);
  await page.mouse.move(x, y);
  const start = await pageTop(page);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => pageTop(page)).toBe(start + 120);
  expect(await insideTop(page)).toBe(0);
  await page.mouse.wheel(0, -120);
  await expect.poll(() => pageTop(page)).toBe(start);

  for (const leave of ['Escape', 'outside']) {
    await page.mouse.click(x, y);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => insideTop(page), leave).toBeGreaterThan(0);
    expect(await pageTop(page), leave).toBe(start);

    if (leave === 'Escape') await page.keyboard.press('Escape');
    else await page.mouse.click(5, y);
    await page.mouse.move(x, y);
    const inside = await insideTop(page);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => pageTop(page), leave).toBe(start + 120);
    expect(await insideTop(page), leave).toBe(inside);
    await page.mouse.wheel(0, -120);
    await expect.poll(() => pageTop(page), leave).toBe(start);
  }
  await expect(frame.getByRole('navigation', {name: 'Primary'})).toBeVisible();
});

test('the preview starts by itself once the page has loaded, and a press before that is kept', async ({
  page,
}) => {
  const letGo = await holdStart(page);
  const {place, frame, asked, problems} = await openHomepage(page);
  await expect(frame.locator('[data-still]').filter({visible: true})).toHaveCount(1);
  await expect(place.getByText('Opening Wisp…').first()).toBeHidden();

  await expect.poll(() => asked.some((one) => one.includes('/assets/start-'))).toBe(true);

  await place.scrollIntoViewIfNeeded();
  const trends = frame.locator('[data-still] a[href="/trends"]').filter({visible: true});
  const {x, y, width, height} = (await trends.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(place.getByText('Opening Wisp…').first()).toBeVisible();
  await expect(place.getByRole('status')).toHaveText('Opening Wisp…');

  letGo();
  await expect(frame.getByRole('heading', {level: 1, name: 'Trends'})).toBeAttached();
  await expect(place.getByText('Opening Wisp…').first()).toBeHidden();
  await expect(hintIn(frame)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('with data saving on, nothing starts before the visitor enters the preview', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'connection', {value: {saveData: true}}),
  );
  const {place, asked} = await openHomepage(page);
  const started = () =>
    asked.filter((one) => /\/preview\/assets\/start-|example-answers/.test(one));
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(3000);
  expect(started()).toEqual([]);
  await place.getByRole('button', {name: 'Look around in Wisp'}).focus();
  await whenReady(page);
  expect(started().length).toBeGreaterThan(0);
});

test('with the app’s server unreachable the visitor keeps the built figures and sees no error', async ({
  page,
}) => {
  const letGo = await holdStart(page);
  const {place, frame, problems} = await openHomepage(page, {isReachable: false});
  const figures = async (shown: string) =>
    (await frame.locator(shown).filter({visible: true}).locator('main').innerText()).match(
      /€\s?[\d,]+(\.\d\d)?/g,
    );
  const built = await figures('[data-still]');
  expect(built!.length).toBeGreaterThan(10);
  letGo();
  await whenReady(page);
  expect(await figures('#live')).toEqual(built);
  await place.scrollIntoViewIfNeeded();
  await place.click({position: {x: 8, y: 8}});
  for (const name of ['Transactions', 'Trends', 'Upcoming', 'Accounts']) {
    await frame.getByRole('link', {name}).first().click();
    await expect(frame.getByRole('heading', {level: 1, name})).toBeAttached();
    await expect(frame.getByText(FAILED)).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

test('by keyboard the visitor enters, moves through, leaves at the far end and with Escape', async ({
  page,
}) => {
  const {place, frame} = await openHomepage(page);
  const cover = place.getByRole('button', {name: 'Look around in Wisp'});
  await cover.focus();
  await page.keyboard.press('Enter');
  await whenReady(page);
  const first = frame.getByRole('link', {name: 'Wisp home'});
  await expect(first).toBeFocused();
  await expect(frame.getByRole('banner', {name: 'Example account'})).toBeVisible();

  const isInside = () => page.evaluate(() => document.activeElement?.tagName === 'IFRAME');
  let steps = 0;
  while ((await isInside()) && steps < 150) {
    await page.keyboard.press('Tab');
    steps++;
  }
  expect(steps).toBeGreaterThan(20);
  expect(steps).toBeLessThan(150);
  expect(
    await page.evaluate(() => {
      const preview = document.querySelector('[data-app-preview]')!;
      return Boolean(
        preview.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }),
  ).toBe(true);

  await page.keyboard.press('Shift+Tab');
  await expect.poll(isInside).toBe(true);
  await page.keyboard.press('Escape');
  expect(await isInside()).toBe(false);
  await page.keyboard.press('Tab');
  expect(await isInside()).toBe(false);
});

test.describe('on a phone', () => {
  test.use(PHONE);

  test('a swipe scrolls the page until the visitor taps the preview', async ({page}) => {
    const {place} = await openHomepage(page);
    await whenReady(page);
    await place.evaluate((element) => element.scrollIntoView({block: 'center'}));
    const {x, y} = await middleOf(page);
    const client = await page.context().newCDPSession(page);
    const swipeUp = async () => {
      const at = (top: number) => [{x, y: top}];
      await client.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: at(y + 80)});
      for (let moved = 0; moved <= 160; moved += 16)
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: at(y + 80 - moved),
        });
      await client.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    };
    const start = await pageTop(page);
    await swipeUp();
    await expect.poll(() => pageTop(page)).toBeGreaterThan(start + 50);
    expect(await insideTop(page)).toBe(0);

    await scrollingStopped(page);
    await place.evaluate((element) => element.scrollIntoView({block: 'center'}));
    await page.touchscreen.tap(x, y);
    await expect(place.getByRole('button', {name: 'Look around in Wisp'})).toBeHidden();
    await swipeUp();
    await expect.poll(() => insideTop(page)).toBeGreaterThan(50);
  });
});

test('every screen of the preview fits and is accessible from 320 to 1440px, and with 150% text', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openHomepage(page);
  await whenReady(page);
  const frame = page.frames()[1]!;
  for (const {width, text} of [
    {width: 320, text: '100%'},
    {width: 320, text: '150%'},
    {width: 390, text: '100%'},
    {width: 768, text: '150%'},
    {width: 1440, text: '100%'},
    {width: 1440, text: '150%'},
  ]) {
    await page.setViewportSize({width, height: 900});
    for (const shown of page.frames())
      await shown.evaluate((size) => (document.documentElement.style.fontSize = size), text);
    for (const path of ['/accounts', '/transactions', '/trends', '/upcoming', '/']) {
      await frame.evaluate((to) => {
        const links = [...document.querySelectorAll<HTMLElement>(`#live a[href="${to}"]`)];
        links.find((link) => link.checkVisibility())!.click();
      }, path);
      await expect(frame.locator('[aria-busy="true"]')).toHaveCount(0);
      const state = `${path}, ${width}px, ${text} text`;
      const sideways = await frame.evaluate(() => {
        const {clientWidth, scrollWidth} = document.documentElement;
        return scrollWidth - clientWidth;
      });
      expect(sideways, state).toBe(0);
      const {violations} = await new AxeBuilder({page})
        .include(['iframe[title="Wisp with an example account"]', '#live'])
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
        .analyze();
      expect(
        violations.map(({id, nodes}) => [id, nodes[0]!.html.slice(0, 160)]),
        state,
      ).toEqual([]);
    }
  }
});
