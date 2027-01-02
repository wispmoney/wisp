import AxeBuilder from '@axe-core/playwright';
import {type Page, devices, expect, test} from '@playwright/test';

import {FAILED, TODAYS_SHOP, hintIn, openHomepage, whenReady} from './preview-page';

const {defaultBrowserType: _, ...PHONE} = devices['Pixel 7'];
const START = '**/preview/assets/start-*.js';
const SCREENS_CODE = '**/preview/assets/routes-*.js';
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

function hold(page: Page, address: string) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  return page
    .route(address, async (route) => {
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
  const letGo = await hold(page, START);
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
  await page.mouse.click(x + width / 2, y + height / 2);

  letGo();
  await expect(frame.getByRole('heading', {level: 1, name: 'Trends'})).toBeAttached();
  await expect(place.getByText('Opening Wisp…').first()).toBeHidden();
  await expect(hintIn(frame)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a press before the preview’s fonts have arrived is kept', async ({page}) => {
  const letGo = await hold(page, '**/preview/assets/*.woff2');
  const {place, frame, problems} = await openHomepage(page, {waitUntil: 'commit'});
  await page.waitForFunction(() =>
    Boolean(document.querySelector<HTMLIFrameElement>('iframe')?.contentWindow?.openPreview),
  );
  await place.scrollIntoViewIfNeeded();
  const trends = frame.locator('[data-still] a[href="/trends"]').filter({visible: true});
  const {x, y, width, height} = (await trends.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(place.getByRole('status')).toHaveText('Opening Wisp…');

  letGo();
  await expect(frame.getByRole('heading', {level: 1, name: 'Trends'})).toBeAttached();
  await expect(place.getByRole('status')).toHaveText('');
  expect(problems).toEqual([]);
});

test('an early press is answered where it was, inside the window and the preview', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 664});
  await hold(page, START);
  const {place} = await openHomepage(page);
  const cover = place.getByRole('button', {name: 'Look around in Wisp'});
  const opening = place.locator('[data-preview-opening]');
  await place.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top - 300));
  const {x: left, y: top, width} = (await place.boundingBox())!;
  const right = left + width;
  const middle = left + width / 2;
  for (const [pressed, x, y] of [
    ['low', middle, 600],
    ['at the bottom right', right - 3, 661],
    ['at the left edge', left + 3, top + 60],
    ['at the top', middle, top + 3],
    ['by keyboard', middle, (top + 664) / 2],
  ] as const) {
    if (pressed === 'by keyboard') await cover.press('Enter');
    else await page.mouse.click(x, y);
    await expect(opening, pressed).toBeVisible();
    const box = (await opening.boundingBox())!;
    expect(box.x, pressed).toBeGreaterThanOrEqual(left);
    expect(box.y, pressed).toBeGreaterThanOrEqual(top);
    expect(box.x + box.width, pressed).toBeLessThanOrEqual(right);
    expect(box.y + box.height, pressed).toBeLessThanOrEqual(664);
    const near = 12;
    expect(Math.abs(box.x + box.width / 2 - x), pressed).toBeLessThan(box.width / 2 + near);
    expect(Math.abs(box.y + box.height / 2 - y), pressed).toBeLessThan(box.height / 2 + near);
    await page.keyboard.press('Escape');
    await expect(opening, pressed).toBeHidden();
  }
});

for (const [failing, address] of [
  ['the page’s code', '**/preview/assets/index-*.js'],
  ['the app’s code', START],
  ['the built figures', '**/preview/assets/answers-*.json'],
  ['a screen’s code', SCREENS_CODE],
] as const)
  test(`a press after a failed start opens the preview, when ${failing} didn’t load at first`, async ({
    page,
  }) => {
    let failed = 0;
    await page.clock.install();
    await page.route(address, (route) => (failed++ ? route.continue() : route.abort()));
    const {place, frame} = await openHomepage(page, {answers: 'none'});
    await expect.poll(() => failed).toBe(1);
    await page.clock.runFor('00:16');
    await place.click({position: {x: 8, y: 8}});
    await whenReady(page);
    await expect(frame.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  });

test('a press after a start that took too long opens the preview', async ({page}) => {
  await page.clock.install();
  await page.addInitScript(() => {
    const Watcher = MutationObserver;
    window.MutationObserver = class extends Watcher {
      override observe() {}
    };
    addEventListener('drawn-in-time', () => (window.MutationObserver = Watcher));
  });
  const {place, frame, problems} = await openHomepage(page);
  await place.click({position: {x: 8, y: 8}});
  await expect(frame.locator('#live main')).toBeAttached();
  await page.clock.runFor('00:16');
  await expect(place.getByRole('status')).toHaveText('');
  await expect(frame.locator('[data-still]').filter({visible: true})).toHaveCount(1);

  await page.frames()[1]!.evaluate(() => dispatchEvent(new Event('drawn-in-time')));
  await place.click({position: {x: 8, y: 8}});
  await whenReady(page);
  await expect(frame.getByText(TODAYS_SHOP).first()).toBeAttached();
  await frame.locator('main button').filter({visible: true}).first().click();
  await expect(hintIn(frame)).toHaveCount(1);
  expect(problems).toEqual([]);
});

test('a screen whose code didn’t load brings the visitor back to a preview that opens again', async ({
  page,
}) => {
  const {place, frame} = await openHomepage(page);
  await whenReady(page);
  let isDown = true;
  await page.route('**/preview/assets/*.js', (route) =>
    isDown ? route.abort() : route.continue(),
  );
  await place.scrollIntoViewIfNeeded();
  await place.click({position: {x: 8, y: 8}});
  await frame.getByRole('link', {name: 'Trends'}).first().click();
  await expect(place.getByRole('button', {name: 'Look around in Wisp'})).toBeVisible();
  isDown = false;
  await place.click({position: {x: 8, y: 8}});
  await whenReady(page);
  await frame.getByRole('link', {name: 'Trends'}).first().click();
  await expect(frame.getByRole('heading', {level: 1, name: 'Trends'})).toBeAttached();
});

test('leaving the preview closes the hint', async ({page}) => {
  const {place, frame} = await openHomepage(page);
  await whenReady(page);
  await place.scrollIntoViewIfNeeded();
  for (const leave of ['Escape', 'outside']) {
    await place.click({position: {x: 8, y: 8}});
    await frame.locator('main button').filter({visible: true}).first().click();
    await expect(hintIn(frame), leave).toBeVisible();
    if (leave === 'Escape') await page.keyboard.press('Escape');
    else await page.mouse.click(5, 300);
    await expect(hintIn(frame), leave).toHaveCount(0, {timeout: 2000});
  }
});

test.describe('in Amsterdam', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  test('past midnight and the next morning the preview stays on the prepared day', async ({
    page,
  }) => {
    await page.clock.install({time: '2027-03-10T23:58:00+01:00'});
    const {place, frame, problems} = await openHomepage(page);
    await whenReady(page);
    await place.scrollIntoViewIfNeeded();
    await place.click({position: {x: 8, y: 8}});
    const openEveryScreen = async () => {
      for (const name of ['Transactions', 'Trends', 'Upcoming', 'Accounts', 'Home']) {
        await frame.getByRole('navigation', {name: 'Primary'}).getByRole('link', {name}).click();
        await expect(frame.getByRole('heading', {level: 1, name})).toBeAttached();
        await expect(frame.locator('#live [aria-busy=true]')).toHaveCount(0);
        await expect(frame.getByText(FAILED)).toHaveCount(0);
        if (name === 'Transactions')
          await expect(frame.getByRole('heading', {level: 2}).first()).toHaveText('Today');
      }
    };
    await page.clock.runFor('05:00');
    await openEveryScreen();

    await page.clock.fastForward('08:00:00');
    await page.frames()[1]!.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange', {bubbles: true}));
    });
    await openEveryScreen();
    expect(problems).toEqual([]);
  });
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

for (const [when, answers] of [
  ['with the app’s server unreachable', 'none'],
  ['when the day’s answers miss a read of the preview', 'incomplete'],
] as const)
  test(`${when} the visitor keeps the built figures and sees no error`, async ({page}) => {
    const letGo = await hold(page, START);
    const {place, frame, problems} = await openHomepage(page, {answers});
    const figures = async (shown: string) =>
      (await frame.locator(shown).filter({visible: true}).locator('main').innerText()).match(
        /€\s?[\d,]+(\.\d\d)?/g,
      );
    const built = await figures('[data-still]');
    expect(built!.length).toBeGreaterThan(10);
    letGo();
    await whenReady(page);
    expect(await figures('#live')).toEqual(built);
    await expect(frame.getByText(TODAYS_SHOP)).toHaveCount(0);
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
