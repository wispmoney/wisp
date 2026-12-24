import {type Locator, type Page, expect, test} from '@playwright/test';

import {expectAccessible} from '../utils/accessibility';
import {runClock} from '../utils/clock';
import {animationsSettled, atLargeText, atUsualText, boxOf} from '../utils/layout';
import {countAfterToasts, setToastsPaused, toasts} from '../utils/toasts';

const raise = (page: Page, sample: string) =>
  page.locator(`[data-sample="${sample}"]`).dispatchEvent('click');

/** Base UI: takes a dispatched click for a press outside the open layer. The development server serves the module. */
const raiseFromCode = (page: Page, kind: 'plain' | 'failure', title: string) =>
  page.evaluate(
    async ({path, ...message}) => {
      const {notice} = (await import(path)) as typeof import('../../src/components/core/notice');
      const say = message.kind === 'plain' ? notice : notice.failure;
      say(message.title, {
        action: message.kind === 'plain' ? undefined : {label: 'Try again', run: () => undefined},
      });
    },
    {path: '/src/components/core/notice.ts', kind, title},
  );

const layer = (page: Page) => page.locator('[data-layer]');
const close = (page: Page) => toasts(page).getByRole('button', {name: 'Close'});

async function openCatalogue(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.goto(`/catalogue.html?theme=${theme}`);
  await expect(page.locator('[data-sample="notice-open"]')).toBeVisible();
}

const FAILURE = "Couldn't save the note. Try again.";
const PLAIN = 'Export ready';
const STAYS = /Can't save data for offline use/;
const LAYERS = {'filter sheet': 'filters-open', menu: 'menu-open', dialog: 'dialog-open'};

const announced = (page: Page) =>
  page.evaluateHandle(() => {
    const said: string[] = [];
    new MutationObserver((changes) => {
      for (const {addedNodes, target} of changes)
        for (const node of addedNodes.length ? addedNodes : [target])
          if (node instanceof HTMLElement && node.checkVisibility())
            for (const text of [node, ...node.querySelectorAll<HTMLElement>('*')].filter(
              (part) => part.matches('p') && part.checkVisibility(),
            )) {
              const how = text.closest('[aria-live]')?.getAttribute('aria-live');
              if (how !== 'off') said.push(`${how}: ${text.textContent}`);
            }
    }).observe(document.querySelector('[data-notices]')!, {
      subtree: true,
      childList: true,
      attributeFilter: ['hidden'],
    });
    return said;
  });

for (const [name, viewport] of Object.entries({
  phone: {width: 390, height: 844},
  wide: {width: 1280, height: 900},
})) {
  test.describe(`on a ${name} screen`, () => {
    test.use({viewport});

    for (const [name, opener] of Object.entries(LAYERS))
      test(`a failure over an open ${name} can be pressed and leaves it open, and a success waits for it to close`, async ({
        page,
      }) => {
        await page.clock.install();
        await openCatalogue(page);
        await page.locator(`[data-sample="${opener}"]`).click();
        await animationsSettled(layer(page));
        await raiseFromCode(page, 'plain', PLAIN);
        await page.clock.runFor(10_000);
        expect(await countAfterToasts(page, toasts(page))).toBe(0);

        for (const label of ['Try again', 'Close']) {
          await raiseFromCode(page, 'failure', FAILURE);
          await expect(toasts(page)).toContainText(FAILURE);
          const button = await boxOf(toasts(page).getByRole('button', {name: label}));
          await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
          await expect(toasts(page)).toBeHidden();
          await expect(layer(page)).toBeVisible();
        }

        await raiseFromCode(page, 'failure', FAILURE);
        await expect(toasts(page)).toContainText(FAILURE);
        await page.keyboard.press('F6');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await expect(toasts(page).getByRole('button', {name: 'Try again'})).toBeFocused();
        await expect(layer(page)).toBeVisible();
        await page.keyboard.press('Enter');
        await expect(toasts(page)).toBeHidden();
        await expect(layer(page)).toBeVisible();

        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(0);
        await page.mouse.move(0, 0);
        await expect(toasts(page)).toContainText(PLAIN);
        await page.clock.runFor(5_000);
        await expect(toasts(page)).toBeVisible();
        await page.clock.runFor(1_100);
        await expect(toasts(page)).toBeHidden();
      });

    test('messages show one at a time, and one that stays comes back until it is closed', async ({
      page,
    }) => {
      await page.clock.install();
      await openCatalogue(page);
      await raise(page, 'notice-stays-open');
      await expect(toasts(page)).toContainText(STAYS);
      await runClock(page, 60_000);
      await expect(toasts(page)).toContainText(STAYS);

      await raise(page, 'notice-failure-open');
      await expect(toasts(page)).toHaveText(FAILURE);
      await raise(page, 'notice-long-open');
      await expect(toasts(page)).toContainText("Can't reach Wisp");
      await page.clock.runFor(6_100);
      await expect(toasts(page)).toHaveText(FAILURE);
      await raise(page, 'notice-plain-open');
      await expect(toasts(page)).toHaveText(PLAIN);
      await page.clock.runFor(6_100);
      await expect(toasts(page)).toContainText(STAYS);
      await close(page).click();
      await expect(page.locator('[data-notices] p')).toHaveCount(0);

      await page.mouse.move(0, 0);
      await raise(page, 'notice-failure-open');
      await raise(page, 'notice-stays-open');
      await expect(page.locator('[data-notices] p')).toHaveCount(3);
      await expect(toasts(page)).toHaveText(FAILURE);
      await page.clock.runFor(6_100);
      await expect(toasts(page)).toContainText(STAYS);
    });

    test('a waiting message becomes its result in place, and a repeated message replaces itself', async ({
      page,
    }) => {
      await page.clock.install();
      await openCatalogue(page);
      await raise(page, 'notice-waiting-open');
      await expect(toasts(page)).toHaveText('Confirming your new email…');
      await runClock(page, 60_000);
      const before = await boxOf(toasts(page));
      await raise(page, 'notice-result-open');
      await expect(toasts(page)).toHaveText('Email changed');
      const after = await boxOf(toasts(page));
      expect(after.y + after.height).toBeCloseTo(before.y + before.height, 0);
      await page.clock.runFor(6_100);
      await expect(toasts(page)).toBeHidden();

      await raise(page, 'notice-long-open');
      await page.clock.runFor(4_000);
      await raise(page, 'notice-long-open');
      expect(await countAfterToasts(page, page.locator('[data-notice="failure"]'))).toBe(1);
      await page.clock.runFor(4_000);
      await expect(toasts(page)).toBeVisible();
    });

    test('a message waits while the tab is hidden', async ({page}) => {
      await page.clock.install();
      await openCatalogue(page);
      await setToastsPaused(page, true);
      await raise(page, 'notice-plain-open');
      await runClock(page, 60_000);
      await setToastsPaused(page, false);
      await expect(toasts(page)).toHaveText(PLAIN);
      await page.clock.runFor(6_100);
      await expect(toasts(page)).toBeHidden();
    });

    test('a failure is announced at once and others politely, each once', async ({page}) => {
      await page.clock.install();
      await openCatalogue(page);
      const said = await announced(page);
      await raise(page, 'notice-stays-open');
      await expect(toasts(page)).toContainText(STAYS);
      await raise(page, 'notice-failure-open');
      await expect(toasts(page)).toHaveText(FAILURE);
      await page.clock.runFor(6_100);
      await expect(toasts(page)).toContainText(STAYS);
      expect(await said.jsonValue()).toEqual([
        "polite: Can't save data for offline use",
        'polite: The browser refused to store it. What you open now may not work offline.',
        `assertive: ${FAILURE}`,
      ]);
    });

    test('Close works by keyboard and is named for screen readers', async ({page}) => {
      await openCatalogue(page);
      const opener = page.locator('[data-sample="notice-failure-open"]');
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(close(page)).toBeVisible();
      await page.keyboard.press('F6');
      await page.keyboard.press('Tab');
      await expect(toasts(page)).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(close(page)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(toasts(page)).toBeHidden();
      await expect(opener).toBeFocused();
    });
  });
}

const cutParts = (message: Locator) =>
  message.evaluate((root) => {
    const outer = root.getBoundingClientRect();
    return [...root.querySelectorAll('p, button, svg')].flatMap((part) => {
      const box = part.getBoundingClientRect();
      const isOutside =
        box.left < outer.left - 0.5 ||
        box.right > outer.right + 0.5 ||
        box.top < outer.top - 0.5 ||
        box.bottom > outer.bottom + 0.5;
      return isOutside || part.scrollWidth > part.clientWidth + 1 ? [part.textContent] : [];
    });
  });

for (const width of [320, 390, 999, 1000, 1440])
  test(`the longest message fits at ${width} px, at usual and 150% text, and moves nothing on the page`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await openCatalogue(page);
    for (const atSize of [atUsualText, atLargeText])
      await atSize(page, async () => {
        const opener = page.locator('[data-sample="notice-long-open"]');
        const still = await boxOf(opener);
        for (const sample of ['notice-long-open', 'notice-stays-open']) {
          await raise(page, sample);
          await expect(toasts(page)).toBeVisible();
          const box = await boxOf(toasts(page));
          expect(box.x, sample).toBeGreaterThanOrEqual(12);
          expect(box.x + box.width, sample).toBeLessThanOrEqual(width - 12);
          expect(await cutParts(toasts(page)), sample).toEqual([]);
          expect(await boxOf(opener)).toEqual(still);
          await close(page).click();
        }
      });
  });

test('every kind of message meets WCAG 2.2 AA in both themes', async ({page}) => {
  for (const theme of ['light', 'dark'] as const) {
    await openCatalogue(page, theme);
    for (const sample of ['open', 'long-open', 'waiting-open']) {
      await raise(page, `notice-${sample}`);
      await expect(toasts(page)).toBeVisible();
      await expectAccessible(page);
    }
  }
});

test('a swipe down on a touch screen closes a message', async ({browser, browserName, baseURL}) => {
  test.skip(browserName !== 'chromium', "needs Chromium's touch input");
  const context = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: {width: 390, height: 844},
  });
  const page = await context.newPage();
  await openCatalogue(page);
  await raise(page, 'notice-stays-open');
  const box = await boxOf(toasts(page));
  const touch = await context.newCDPSession(page);
  const at = (y: number) => ({x: box.x + 90, y: box.y + 20 + y});
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [at(0)]});
  for (const y of [5, 15, 30, 45, 60])
    await touch.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [at(y)]});
  await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await expect(toasts(page)).toBeHidden();
  await context.close();
});
