import {type Locator, type Page, expect, test} from '@playwright/test';

import {expectAccessible} from '../utils/accessibility';
import {openCatalogue as openSections} from '../utils/catalogue';
import {runClock} from '../utils/clock';
import {animationsSettled, atLargeText, atUsualText, boxOf} from '../utils/layout';
import {countAfterToasts, setToastsPaused, toasts} from '../utils/toasts';

const raise = (page: Page, sample: string) =>
  page.locator(`[data-sample="${sample}"]`).dispatchEvent('click');

const raiseWithoutPress = (page: Page, kind: 'plain' | 'failure', title: string) =>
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

const SECTIONS = ['layers', 'menus', 'dialogs', 'notices'];
const openCatalogue = (page: Page, theme?: 'light' | 'dark') =>
  openSections(page, {sections: SECTIONS, theme});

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
        await raiseWithoutPress(page, 'plain', PLAIN);
        await page.clock.runFor(10_000);
        expect(await countAfterToasts(page, toasts(page))).toBe(0);

        for (const label of ['Try again', 'Close']) {
          await raiseWithoutPress(page, 'failure', FAILURE);
          await expect(toasts(page)).toContainText(FAILURE);
          const button = await boxOf(toasts(page).getByRole('button', {name: label}));
          await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
          await expect(toasts(page)).toBeHidden();
          await expect(layer(page)).toBeVisible();
        }

        await raiseWithoutPress(page, 'failure', FAILURE);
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
        await page.clock.runFor(3_500);
        await expect(toasts(page)).toBeVisible();
        await page.clock.runFor(700);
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
      await expect(toasts(page)).toContainText("Can't reach Wisp, so the change may not be saved.");
      await page.clock.runFor(6_100);
      await expect(toasts(page)).toHaveText(FAILURE);
      await raise(page, 'notice-plain-open');
      await expect(toasts(page)).toHaveText(PLAIN);
      await page.clock.runFor(4_100);
      await expect(toasts(page)).toHaveText(FAILURE);
      await page.clock.runFor(5_000);
      await expect(toasts(page)).toHaveText(FAILURE);
      await page.clock.runFor(1_100);
      await expect(toasts(page)).toContainText(STAYS);

      await raise(page, 'notice-short-open');
      await raise(page, 'notice-plain-open');
      await expect(toasts(page)).toHaveText(PLAIN);
      await page.clock.runFor(4_100);
      await expect(toasts(page)).toContainText('Imported 1 file');
      await page.clock.runFor(5_000);
      await expect(toasts(page)).toContainText('Imported 1 file');
      await close(page).click();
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
      await expect(toasts(page)).toHaveCSS('translate', 'none');
      const before = await boxOf(toasts(page));
      await raise(page, 'notice-result-open');
      await expect(toasts(page)).toHaveText('Email changed');
      const after = await boxOf(toasts(page));
      expect(after.y + after.height).toBeCloseTo(before.y + before.height, 0);
      await page.clock.runFor(4_100);
      await expect(toasts(page)).toBeHidden();

      for (const sample of ['notice-long-open', 'notice-failure-open']) {
        await raise(page, sample);
        await page.clock.runFor(4_000);
        await raise(page, sample);
        expect(await countAfterToasts(page, page.locator('[data-notice="failure"]'))).toBe(1);
        await page.clock.runFor(4_000);
        await expect(toasts(page)).toBeVisible();
        await close(page).click();
        await expect(page.locator('[data-notice="failure"]')).toHaveCount(0);
      }
    });

    test('a message waits while the tab is hidden', async ({page}) => {
      await page.clock.install();
      await openCatalogue(page);
      await page.clock.pauseAt(Date.now() + 1_000);
      await setToastsPaused(page, true);
      await raise(page, 'notice-plain-open');
      await runClock(page, 60_000);
      await setToastsPaused(page, false);
      await expect(toasts(page)).toHaveText(PLAIN);
      await page.clock.runFor(3_500);
      await expect(toasts(page)).toBeVisible();
      await page.clock.runFor(700);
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
        "polite: Your browser didn't allow it. What you open now may not work offline.",
        `assertive: ${FAILURE}`,
      ]);
    });

    test('Close works by keyboard and is named for screen readers', async ({page}) => {
      await openCatalogue(page);
      const opener = page.locator('[data-sample="notice-failure-open"]');
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(close(page)).toBeVisible();
      const message = await boxOf(toasts(page));
      await page.keyboard.press('F6');
      const outlined = page.locator('[data-notices]');
      await expect(outlined).toBeFocused();
      await expect(outlined).toHaveCSS('outline-style', 'solid');
      expect((await boxOf(outlined)).width).toBeCloseTo(message.width, 0);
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

for (const theme of ['light', 'dark'] as const)
  test(`every kind of message meets WCAG 2.2 AA in the ${theme} theme`, async ({page}) => {
    await openCatalogue(page, theme);
    for (const sample of ['open', 'long-open', 'waiting-open']) {
      await raise(page, `notice-${sample}`);
      await expect(toasts(page)).toBeVisible();
      await expectAccessible(page);
    }
  });

type Point = {x: number; y: number};
type Pointer = {
  press: (x: number, y: number) => Promise<void>;
  move: (x: number, y: number) => Promise<void>;
  lift: () => Promise<void>;
};

function openMouse(page: Page): Pointer {
  return {
    press: async (x, y) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
    },
    move: (x, y) => page.mouse.move(x, y),
    lift: () => page.mouse.up(),
  };
}

async function openFinger(page: Page): Promise<Pointer> {
  const touch = await page.context().newCDPSession(page);
  const send = async (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Point[]) => {
    await touch.send('Input.dispatchTouchEvent', {type, touchPoints});
  };
  return {
    press: (x, y) => send('touchStart', [{x, y}]),
    move: (x, y) => send('touchMove', [{x, y}]),
    lift: () => send('touchEnd', []),
  };
}

const POINTERS = {
  finger: {
    open: openFinger,
    screen: {hasTouch: true, isMobile: true, viewport: {width: 390, height: 844}},
  },
  mouse: {open: openMouse, screen: {viewport: {width: 1280, height: 900}}},
};

const SWIPES = {left: [-1, 0], right: [1, 0], down: [0, 1]} as const;

async function swipe(
  page: Page,
  [x, y]: readonly [number, number],
  distance: number,
  {press, move, lift}: Pointer,
) {
  const before = await boxOf(toasts(page));
  const from = {x: before.x + 60, y: before.y + before.height / 2};
  await press(from.x, from.y);
  for (const part of [0.1, 0.4, 0.7, 1])
    await move(from.x + x * distance * part, from.y + y * distance * part);
  const during = await boxOf(toasts(page));
  expect(Math.abs(during.x - before.x - x * distance)).toBeLessThan(distance * 0.2);
  expect(Math.abs(during.y - before.y - y * distance)).toBeLessThan(distance * 0.2);
  await lift();
  return before;
}

for (const input of ['finger', 'mouse'] as const)
  test(`a message follows a ${input} left, right and down, springs back from a short swipe and leaves on a long one`, async ({
    browser,
    browserName,
    baseURL,
  }) => {
    test.skip(input === 'finger' && browserName !== 'chromium', "needs Chromium's touch input");
    const context = await browser.newContext({baseURL, ...POINTERS[input].screen});
    const page = await context.newPage();
    await openCatalogue(page);
    const pointer = await POINTERS[input].open(page);

    for (const direction of Object.values(SWIPES)) {
      await raise(page, 'notice-stays-open');
      await animationsSettled(toasts(page));
      const before = await swipe(page, direction, 25, pointer);
      await expect.poll(() => boxOf(toasts(page))).toEqual(before);
      await swipe(page, direction, 70, pointer);
      await expect(page.locator('[data-notices] p')).toHaveCount(0);
    }
    await context.close();
  });

for (const width of [390, 1280])
  test(`a message is as wide as its text at ${width} px`, async ({page}) => {
    await page.setViewportSize({width, height: 844});
    await openCatalogue(page);
    for (const sample of ['notice-plain-open', 'notice-failure-open', 'notice-short-open']) {
      await raise(page, sample);
      const spare = await toasts(page).evaluate((message) => {
        const range = document.createRange();
        range.selectNodeContents(message.querySelector('p')!);
        const [next] = message.querySelectorAll('button');
        return next.getBoundingClientRect().left - range.getBoundingClientRect().right;
      });
      expect(spare, sample).toBeGreaterThanOrEqual(6);
      expect(spare, sample).toBeLessThanOrEqual(19);
      await close(page).click();
    }
  });

test('a message sits above the dock, at the edge when logged out, and above the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const room = async () => {
    await raise(page, 'notice-plain-open');
    await animationsSettled(toasts(page));
    const box = await boxOf(toasts(page));
    return 844 - box.y - box.height;
  };
  await openCatalogue(page);
  expect(await room()).toBe(87);
  await page.evaluate(() => {
    Object.defineProperty(VisualViewport.prototype, 'height', {get: () => 500});
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect.poll(room).toBe(844 - 500 + 12);
  await page.evaluate(() => {
    Object.defineProperty(VisualViewport.prototype, 'offsetTop', {get: () => 120});
    window.visualViewport!.dispatchEvent(new Event('scroll'));
  });
  await expect.poll(room).toBe(844 - 120 - 500 + 12);
  await page.goto('/catalogue.html?logged-out&section=notices');
  await expect.poll(room).toBe(12);
});

const framesOf = (page: Page, press: {sample?: string; close?: boolean}) =>
  page.evaluate(async ({sample, close}) => {
    const shown = () =>
      [...document.querySelectorAll<HTMLElement>('[data-notices] > [role=group]')].filter(
        (message) => message.checkVisibility(),
      );
    if (close) shown()[0].querySelector<HTMLElement>('[aria-label="Close"]')!.click();
    else document.querySelector<HTMLElement>(`[data-sample="${sample}"]`)!.click();
    const frames: {at: number; opacity: number; rise: number}[] = [];
    const start = performance.now();
    while (performance.now() - start < 400) {
      await new Promise(requestAnimationFrame);
      const messages = shown();
      if (messages.length > 1) throw new Error('two messages at once');
      for (const message of messages) {
        const {opacity, translate} = getComputedStyle(message);
        const rise = parseFloat(translate.split(' ')[1] ?? '0');
        frames.push({at: performance.now() - start, opacity: Number(opacity), rise});
      }
    }
    return frames;
  }, press);

const lowest = (frames: {opacity: number}[]) => Math.min(...frames.map(({opacity}) => opacity));
const highest = (frames: {rise: number}[]) => Math.max(...frames.map(({rise}) => rise));

for (const reducedMotion of ['no-preference', 'reduce'] as const)
  test(`with reduced motion ${reducedMotion === 'reduce' ? 'on' : 'off'}, a message fades in and out and one that replaces another doesn't blink`, async ({
    page,
  }) => {
    await page.emulateMedia({reducedMotion});
    await openCatalogue(page);
    const arriving = await framesOf(page, {sample: 'notice-failure-open'});
    expect(lowest(arriving)).toBeLessThan(0.6);
    expect(arriving[arriving.length - 1]).toMatchObject({opacity: 1, rise: 0});
    const rise = highest(arriving);
    expect(rise > 0 && rise <= 8).toBe(reducedMotion === 'no-preference');

    for (const sample of ['notice-failure-open', 'notice-long-open']) {
      const replacing = await framesOf(page, {sample});
      expect(lowest(replacing), sample).toBe(1);
      expect(highest(replacing), sample).toBe(0);
    }
    expect(lowest(await framesOf(page, {close: true})), 'the one behind is there').toBe(1);

    const leaving = await framesOf(page, {close: true});
    expect(lowest(leaving)).toBeLessThan(0.6);
    expect(leaving[leaving.length - 1].at).toBeLessThan(250);
    await expect(page.locator('[data-notices] p')).toHaveCount(0);
  });

test('Close works while a message is still fading in', async ({page}) => {
  await openCatalogue(page);
  const leaving = await page.evaluate(async () => {
    document.querySelector<HTMLElement>('[data-sample="notice-stays-open"]')!.click();
    const message = () => document.querySelector<HTMLElement>('[data-notice="warning"]');
    const opacity = () => (message() ? Number(getComputedStyle(message()!).opacity) : null);
    while ((opacity() ?? 0) < 0.3) await new Promise(requestAnimationFrame);
    const seen = [opacity()];
    message()!.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
    const until = performance.now() + 500;
    while (message() && performance.now() < until) {
      await new Promise(requestAnimationFrame);
      seen.push(opacity());
    }
    return seen;
  });
  expect(leaving[0]).toBeLessThan(1);
  expect(leaving.length, JSON.stringify(leaving)).toBeGreaterThan(3);
  expect(leaving[leaving.length - 1]).toBeNull();
});

for (const width of [390, 1280])
  test(`at ${width}px the icon of a message with only a title and a button stands beside the title's first line`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openSections(page, {sections: ['page-messages']});
    const message = page.locator('[data-sample="page-message-action"]');
    const middleOfFirstLine = () =>
      message.locator('h3').evaluate((title) => {
        const words = document.createRange();
        words.selectNodeContents(title);
        const [{top, bottom}] = words.getClientRects();
        return (top + bottom) / 2;
      });
    for (const text of [atUsualText, atLargeText])
      await text(page, async () => {
        const icon = await boxOf(message.locator('svg').first());
        expect(Math.abs(icon.y + icon.height / 2 - (await middleOfFirstLine()))).toBeLessThan(1);
      });
  });
