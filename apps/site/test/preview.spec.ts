import {type Frame, type Page, devices, expect, test} from '@playwright/test';

import {FAILED, HINT, TODAYS_SHOP, openHomepage, whenReady} from './preview-page';

const {defaultBrowserType: _, ...PHONE} = devices['Pixel 7'];
const DEVICES = {
  desktop: {viewport: {width: 1280, height: 900}},
  phone: PHONE,
};
const SCREENS = ['Home', 'Transactions', 'Trends', 'Upcoming', 'Accounts'] as const;
type Screen = (typeof SCREENS)[number];
const APP_ZONE = 'Europe/Amsterdam';
const today = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', {timeZone: APP_ZONE, ...options}).format();
const DAY = today({day: 'numeric', month: 'short'}).replace('Sept', 'Sep');
const CONTROLS =
  ':is(a[href], button, input, select, textarea, summary, [role=slider], [role=tab], [role=checkbox]):not([data-notices] *)';
const OWN_FILES = /^GET \S+\/(?:preview\/assets|_astro)\//;
const NO_WAITING = '[aria-busy="true"]';

const frameOf = (page: Page) => page.frames().find((frame) => frame.url().endsWith('/preview'))!;

async function openScreen(frame: Frame, name: Screen, isPhone: boolean) {
  const primary = frame.getByRole('navigation', {name: 'Primary'});
  if (isPhone && name === 'Accounts') {
    await primary.getByRole('link', {name: 'Home'}).click();
    await frame.locator('a[href="/accounts"]').filter({visible: true}).first().click();
  } else await primary.getByRole('link', {name}).click();
  await expect(frame.getByRole('heading', {level: 1, name})).toBeAttached();
  await expect(frame.locator(NO_WAITING)).toHaveCount(0);
}

const ALIKE = 5;
const LAYERS = '[role=dialog], [role=menu], [role=listbox], [role=tooltip]';

const stateOf = (frame: Frame) =>
  frame.evaluate(
    ([hint, layers]) => {
      const main = document.querySelector('main')!;
      const shown = (query: string) =>
        [...document.querySelectorAll(query)].filter((one) => one.checkVisibility());
      return {
        title: document.querySelector('h1')!.textContent,
        words: main.innerText.replaceAll(hint!, '').replace(/\s+/g, ' ').trim().slice(0, 1500),
        layers: shown(layers!).length,
        open: shown('[aria-expanded=true]').length,
        chosen: shown('[aria-checked=true], [aria-selected=true], [aria-pressed=true]').map(
          (one) => one.textContent,
        ),
        typed: [...document.querySelectorAll('input')].map(({value}) => value),
      };
    },
    [HINT, LAYERS],
  );

const closeHint = (frame: Frame) =>
  frame.evaluate(async (hint) => {
    const notices = document.querySelector<HTMLElement>('[data-notices]')!;
    const until = async (isShown: boolean) => {
      for (let wait = 0; wait < 100; wait++) {
        if (notices.innerText.includes(hint) === isShown) return true;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return false;
    };
    if (!(await until(true))) return false;
    notices.querySelector('button')!.click();
    return until(false);
  }, HINT);

for (const [device, settings] of Object.entries(DEVICES)) {
  const isPhone = device === 'phone';
  test.describe(device, () => {
    test.use({...settings, contextOptions: {reducedMotion: 'reduce'}});

    test('the five screens open from the app’s own navigation, with today as the last day', async ({
      page,
    }) => {
      const {place, problems, outside, frame: shown} = await openHomepage(page);
      await whenReady(page);
      const frame = frameOf(page);
      await place.scrollIntoViewIfNeeded();
      await place.click({position: {x: 8, y: 8}});

      await expect(shown.getByText(DAY).filter({visible: true}).first()).toBeVisible();
      for (const name of SCREENS) {
        if (name !== 'Home') await openScreen(frame, name, isPhone);
        const main = frame.locator('main');
        expect((await main.innerText()).length, name).toBeGreaterThan(200);
        await expect(main, name).not.toContainText(FAILED);
      }
      await openScreen(frame, 'Transactions', isPhone);
      await expect(frame.getByRole('heading', {level: 2}).first()).toHaveText('Today');
      await expect(frame.getByText(TODAYS_SHOP).first()).toBeVisible();
      const end = frame.locator('[data-list-end]');
      await end.evaluate(async (element) => {
        for (let step = 0; step < 20; step++) {
          element.scrollIntoView();
          await new Promise(requestAnimationFrame);
        }
      });
      await expect(end).toBeInViewport({ratio: 0});
      await expect(end).toHaveText('');
      await expect(frame.locator('main')).not.toContainText(FAILED);
      const scroller = frame.locator('[data-page-scroller]');
      expect(await scroller.evaluate(({scrollTop}) => scrollTop)).toBeGreaterThan(500);
      await openScreen(frame, 'Trends', isPhone);
      await expect.poll(() => scroller.evaluate(({scrollTop}) => scrollTop)).toBe(0);
      await expect(frame.locator('main')).toContainText(today({year: 'numeric'}));
      await expect(frame.getByRole('navigation', {name: 'Primary'}).getByRole('link')).toHaveCount(
        isPhone ? 4 : 5,
      );

      expect(new Set(outside.map((address) => new URL(address).hostname))).toEqual(
        new Set(['cloud.umami.is', 'gateway.umami.is']),
      );
      await expect(frame.locator('html')).toHaveCSS('color-scheme', 'dark');
      expect(problems).toEqual([]);
    });

    for (const name of SCREENS)
      test(`every control on ${name} shows the hint and changes nothing, by press and by key`, async ({
        page,
      }) => {
        test.setTimeout(300_000);
        const {place, asked, problems} = await openHomepage(page);
        await whenReady(page);
        const frame = frameOf(page);
        await place.scrollIntoViewIfNeeded();
        await place.click({position: {x: 8, y: 8}});
        if (name !== 'Home') await openScreen(frame, name, isPhone);
        const before = await stateOf(frame);
        const requests = asked.length;

        const controls = frame.locator(CONTROLS).filter({visible: true});
        const count = await controls.count();
        expect(count).toBeGreaterThan(15);
        const walked = new Map<string, number>();
        for (let index = 0; index < count; index++) {
          const control = controls.nth(index);
          const is = await control.evaluate((element) => ({
            html: element.outerHTML.slice(0, 120),
            kind: [element.tagName, element.role, element.className].join(),
            opensScreen: ['/', '/transactions', '/trends', '/upcoming', '/accounts'].includes(
              element.getAttribute('href') ?? '',
            ),
            isOff: element.matches(':disabled, [aria-disabled=true]'),
          }));
          if (is.opensScreen || is.isOff) continue;
          const alike = walked.get(is.kind) ?? 0;
          walked.set(is.kind, alike + 1);
          if (alike >= ALIKE) continue;
          for (const use of ['press', 'Enter', ' ', 'ArrowRight', 'ArrowDown', 'x', 'Delete']) {
            if (use === 'press') await control.click({timeout: 10_000});
            else {
              await control.evaluate((element) => (element as HTMLElement).focus());
              await page.keyboard.press(use);
            }
            if (!['press', 'Enter', ' '].includes(use)) continue;
            expect(await closeHint(frame), `${use}: ${is.html}`).toBe(true);
          }
          await page.mouse.move(0, 0);
          await expect.poll(() => stateOf(frame), is.html).toEqual(before);
        }
        expect(asked.slice(requests).filter((one) => !OWN_FILES.test(one))).toEqual([]);
        expect(problems).toEqual([]);
      });
  });
}
