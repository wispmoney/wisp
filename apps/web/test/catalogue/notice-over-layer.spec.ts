import {type Locator, type Page, expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {runClock} from '../utils/clock';
import {
  animationsSettled,
  atDoubleText,
  atTextSize,
  boxOf,
  drawAtTextSize,
  openPhoneKeyboard,
} from '../utils/layout';
import {toasts} from '../utils/toasts';

const FAILURE = "Couldn't delete your Wisp account. Try again.";
const LONG_FAILURE =
  "Can't reach Wisp, so the change may not be saved. Check it before you try again.";
const MAIN_BUTTONS = ':is([data-variant="primary"], [data-variant="negative"], footer button)';

const layer = (page: Page) => page.locator('[data-layer]');

const raiseFailure = (page: Page, title = FAILURE) =>
  page.evaluate(
    async ({path, title}) => {
      const {notice} = (await import(path)) as typeof import('../../src/components/core/notice');
      notice.failure(title, {action: {label: 'Undo', run: () => undefined}});
    },
    {path: '/src/components/core/notice.ts', title},
  );

const press = (page: Page, sample: string) =>
  page
    .locator(`[data-sample="${sample}"]`)
    .first()
    .evaluate((one) => {
      const button = one.matches('button') ? one : one.querySelector('button');
      (button as HTMLElement | null)?.click();
    });

const coveredParts = (page: Page) =>
  page.evaluate((buttons) => {
    const notice = document
      .querySelector('[data-notice]:not([hidden], [data-ending-style])')!
      .getBoundingClientRect();
    const isCovered = (part: Element) => {
      const box = part.getBoundingClientRect();
      return (
        part.checkVisibility() &&
        box.left < notice.right &&
        box.right > notice.left &&
        box.top < notice.bottom &&
        box.bottom > notice.top
      );
    };
    return [...document.querySelectorAll('[data-layer]')].flatMap((layer) => {
      const hasRoomAbove = layer.getBoundingClientRect().top >= notice.height + 24;
      return [...layer.querySelectorAll(buttons), ...(hasRoomAbove ? [layer] : [])]
        .filter(isCovered)
        .map((part) => (part === layer ? 'the layer' : part.textContent.trim()));
    });
  }, MAIN_BUTTONS);

const pressedInNotice = (page: Page) =>
  page.evaluate(() => {
    const parts = [...document.querySelectorAll('[data-notices] *')];
    return parts.flatMap((part) => {
      const {left, top, width, height} = part.getBoundingClientRect();
      const pressed = document.elementFromPoint(left + width / 2, top + height / 2);
      return pressed?.closest('[data-notices]') ? [part.tagName] : [];
    });
  });

const frame = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

async function coveredWhenOpen(page: Page, sample: string, reopen: () => Promise<void>) {
  await press(page, sample);
  await frame(page);
  if (!(await layer(page).count())) return null;
  await animationsSettled(layer(page).first());
  await raiseFailure(page);
  await expect(toasts(page)).toBeVisible();
  const covered = await coveredParts(page);
  await toasts(page).getByRole('button', {name: 'Close'}).click();
  await page.keyboard.press('Escape');
  await frame(page);
  await frame(page);
  if (await layer(page).count()) await reopen();
  return covered.map((part) => `${sample}: ${part}`);
}

async function expectWhole(page: Page, height: number) {
  const box = await boxOf(toasts(page));
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

test.use({reducedMotion: 'reduce'});

const PARTS = {failures: 3, layers: 4, menus: 1, dialogs: 1};
for (const [width, height, textSize] of [
  [390, 844, 100],
  [768, 1024, 100],
  [999, 700, 100],
  [390, 844, 150],
  [320, 640, 200],
])
  for (const [section, part, parts] of Object.entries(PARTS).flatMap(([section, parts]) =>
    Array.from({length: parts}, (_, part) => [section, part, parts] as const),
  ))
    test(`at ${width} px and ${textSize}% text a message stands above every open layer in "${section}", or above its buttons (${part + 1}/${parts})`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height});
      const open = async () => {
        await openCatalogue(page, {sections: [section]});
        await drawAtTextSize(page, textSize);
      };
      await open();
      const samples = await page
        .locator('[data-sample]')
        .evaluateAll((all) => [...new Set(all.map((one) => one.getAttribute('data-sample')!))]);
      const size = Math.ceil(samples.length / parts);
      const seen: (string[] | null)[] = [];
      for (const sample of samples.slice(part * size, (part + 1) * size))
        seen.push(await coveredWhenOpen(page, sample, open));
      const opened = seen.filter((covered) => covered !== null);
      expect(opened.length).toBeGreaterThan(0);
      expect(opened.flat()).toEqual([]);
    });

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, reducedMotion: 'no-preference'});

  test('a message moves above a sheet that opens under it, follows its height, and goes back above the dock', async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['failures', 'layers']});
    await raiseFailure(page);
    await animationsSettled(toasts(page));
    const atRest = await boxOf(toasts(page));
    expect(844 - atRest.y - atRest.height).toBe(87);

    const covered = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('[data-sample="filters-open"]')!.click();
      const heights: boolean[] = [];
      const start = performance.now();
      while (performance.now() - start < 600) {
        await new Promise(requestAnimationFrame);
        const notice = document.querySelector('[data-notices]')!.getBoundingClientRect();
        const sheet = document.querySelector('[data-layer="sheet"]')?.getBoundingClientRect();
        if (sheet) heights.push(notice.bottom > sheet.top);
      }
      return heights;
    });
    expect(covered.length).toBeGreaterThan(0);
    expect(covered).not.toContain(true);

    const gap = async () => {
      const notice = await boxOf(toasts(page));
      return Math.round((await boxOf(layer(page))).y - notice.y - notice.height);
    };
    expect(await gap()).toBe(12);
    const before = await boxOf(layer(page));
    await layer(page)
      .locator('footer')
      .evaluate((footer) => {
        footer.style.paddingTop = '60px';
      });
    await expect.poll(async () => (await boxOf(layer(page))).y).toBeLessThan(before.y);
    await expect.poll(gap).toBe(12);

    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);
    expect(await boxOf(toasts(page))).toEqual(atRest);
  });

  test('a message that arrives over a sheet fades in at its place, off the buttons', async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['layers']});
    await atDoubleText(page, async () => {
      await page.evaluate(() => document.documentElement.toggleAttribute('data-dockless', true));
      await press(page, 'tall-open');
      await animationsSettled(layer(page));
      const frames = page.evaluate(async () => {
        const seen: number[] = [];
        const start = performance.now();
        while (performance.now() - start < 1_500) {
          await new Promise(requestAnimationFrame);
          const notice = document.querySelector('[data-notices] > [role=group]');
          if (!notice) continue;
          const buttons = document.querySelector('[data-layer] footer')!;
          const {bottom} = notice.getBoundingClientRect();
          const {top} = buttons.getBoundingClientRect();
          seen.push(bottom - top);
        }
        return seen;
      });
      await raiseFailure(page);
      const seen = await frames;
      expect(seen.length).toBeGreaterThan(0);
      expect(Math.max(...seen)).toBeLessThanOrEqual(0);
    });
  });

  test('a message stays above a confirmation that grows', async ({page}) => {
    await openCatalogue(page, {sections: ['dialogs']});
    await press(page, 'dialog-open');
    await animationsSettled(layer(page));
    await raiseFailure(page);
    const before = await boxOf(layer(page));
    await layer(page)
      .locator('form')
      .evaluate((form) => {
        form.style.paddingTop = '80px';
      });
    expect((await boxOf(layer(page))).y).toBeLessThan(before.y - 60);
    await expect
      .poll(async () => {
        const notice = await boxOf(toasts(page));
        return Math.round((await boxOf(layer(page))).y - notice.y - notice.height);
      })
      .toBe(12);
  });

  test('a message over a sheet that fills the screen stands right above its buttons', async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['layers']});
    await page.evaluate(() => document.documentElement.toggleAttribute('data-dockless', true));
    await press(page, 'tall-open');
    await animationsSettled(layer(page));
    await raiseFailure(page);
    await animationsSettled(toasts(page));
    const notice = await boxOf(toasts(page));
    const buttons = await boxOf(layer(page).locator('footer'));
    expect(buttons.y - notice.y - notice.height).toBeCloseTo(12, 0);
  });
});

for (const [name, size, heightInView, textSizes] of [
  ['a narrow phone', {width: 320, height: 640}, 640, [100, 150, 200]],
  ['a phone with its keyboard open', {width: 320, height: 700}, 420, [100, 150]],
  ['a low window', {width: 700, height: 360}, 360, [100, 150, 200]],
] as const)
  test(`on ${name} a message over a sheet is whole and off its buttons at ${textSizes.join(', ')}% text`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openCatalogue(page, {sections: ['layers']});
    await press(page, 'filters-open');
    await animationsSettled(layer(page));
    await layer(page).getByLabel('Note contains').focus();
    await openPhoneKeyboard(page, heightInView);
    for (const textSize of textSizes)
      await atTextSize(page, textSize, async () => {
        await raiseFailure(page);
        await expect(toasts(page)).toBeVisible();
        await expect(async () => {
          await expectWhole(page, heightInView);
          expect(await coveredParts(page)).toEqual([]);
        }).toPass();
        await toasts(page).getByRole('button', {name: 'Close'}).click();
      });
  });

const inNoteField = (page: Page) => layer(page).getByLabel('Note contains').focus();
const inMenu = (page: Page) => expect(layer(page).locator(':focus')).toHaveCount(1);

for (const {over, sample, focus, height, inView, endsBy} of [
  {
    over: 'a sheet with buttons',
    sample: 'filters-open',
    focus: inNoteField,
    height: 700,
    inView: 420,
    endsBy: 'keyboard',
  },
  {
    over: 'a menu without buttons',
    sample: 'menu-open',
    focus: inMenu,
    height: 640,
    inView: 250,
    endsBy: 'keyboard',
  },
  {
    over: 'a menu in a low window',
    sample: 'menu-open',
    focus: inMenu,
    height: 250,
    inView: 250,
    endsBy: 'layer',
  },
] as const)
  test(`a message without room over ${over} is read out at once and waits, and shows for its full time once the ${endsBy} closes`, async ({
    page,
  }) => {
    const ends = {
      keyboard: () => openPhoneKeyboard(page, height),
      layer: () => page.keyboard.press('Escape'),
    };
    await page.clock.install();
    await page.setViewportSize({width: 320, height});
    await openCatalogue(page, {sections: ['layers', 'menus']});
    await press(page, sample);
    await animationsSettled(layer(page));
    await focus(page);
    await openPhoneKeyboard(page, inView);
    await atDoubleText(page, async () => {
      await raiseFailure(page);
      const notices = page.locator('[data-notices]');
      const words = notices.getByRole('paragraph').filter({hasText: FAILURE});
      await expect(words).toHaveCount(1);
      await expect(toasts(page)).toBeHidden();
      await expect(notices.getByRole('button')).toHaveCount(0);
      expect(await pressedInNotice(page)).toEqual([]);
      await runClock(page, 20_000);
      await expect(toasts(page)).toBeHidden();
      await expect(words).toHaveCount(1);

      await ends[endsBy]();
      await expect(toasts(page)).toBeVisible();
      await expect.poll(() => coveredParts(page)).toEqual([]);
      await expect(notices.getByRole('button', {name: 'Close'})).toHaveCount(1);
      await page.mouse.move(0, 0);
      await page.clock.runFor(5_000);
      await expect(toasts(page)).toBeVisible();
      await page.clock.runFor(1_500);
      await expect(toasts(page)).toBeHidden();
    });
  });

test('a message over a sheet leaves the field being typed in free where it can, and shows over it where no other place is left', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openCatalogue(page, {sections: ['layers']});
  await press(page, 'filters-open');
  await animationsSettled(layer(page));
  const field = layer(page).getByLabel('Note contains');
  await field.focus();
  await openPhoneKeyboard(page, 480);
  await raiseFailure(page, LONG_FAILURE);
  await animationsSettled(toasts(page));
  const spaceTo = async (part: Locator) => {
    const notice = await boxOf(toasts(page));
    return Math.round((await boxOf(part)).y - notice.y - notice.height);
  };
  const buttons = layer(page).locator('footer');
  await expect.poll(() => spaceTo(field)).toBe(12);
  await expectWhole(page, 480);

  await openPhoneKeyboard(page, 844);
  await page.setViewportSize({width: 390, height: 480});
  await layer(page).getByLabel('From').focus();
  await expect.poll(() => spaceTo(buttons)).toBe(12);
  await field.focus();
  await expect.poll(() => spaceTo(field)).toBe(12);

  const {height} = await boxOf(toasts(page));
  await field.evaluate((one, top) => {
    one.style.translate = `0 ${top - one.getBoundingClientRect().top}px`;
    const layer = one.closest('[data-layer]')!;
    const higherButtons = document.createElement('div');
    higherButtons.dataset.layerButtons = 'higher';
    Object.assign(higherButtons.style, {
      position: 'absolute',
      insetInline: '0',
      bottom: '0',
      height: `${layer.getBoundingClientRect().bottom - top - 82}px`,
    });
    layer.append(higherButtons);
  }, height + 18);
  await expect.poll(() => spaceTo(field)).toBe(6);
  expect((await boxOf(toasts(page))).y).toBeCloseTo(12, 0);
  await page.locator('[data-layer-buttons="higher"]').evaluate((one) => one.remove());

  await field.evaluate((one) => {
    one.style.removeProperty('translate');
    one.style.height = '600px';
    one.scrollIntoView({block: 'end'});
  });
  await expect.poll(() => spaceTo(buttons)).toBe(12);
  expect(await spaceTo(field)).toBeLessThan(0);
  await expectWhole(page, 480);
});

for (const label of ['Undo', 'Close'])
  test(`a tap on ${label} in a message over a sheet leaves the sheet open with its focus`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      hasTouch: true,
      viewport: {width: 390, height: 844},
    });
    const page = await context.newPage();
    await openCatalogue(page, {sections: ['layers']});
    await press(page, 'filters-open');
    await animationsSettled(layer(page));
    const field = layer(page).getByLabel('Note contains');
    await field.focus();
    await raiseFailure(page);
    await toasts(page).getByRole('button', {name: label}).tap();
    await expect(toasts(page)).toBeHidden();
    await expect(layer(page)).toBeVisible();
    await expect(field).toBeFocused();
    await context.close();
  });

test('from 1000 px a message keeps its corner, also where it touches an open dialog', async ({
  page,
}) => {
  await page.setViewportSize({width: 1000, height: 480});
  await openCatalogue(page, {sections: ['failures']});
  await raiseFailure(page);
  const alone = await boxOf(toasts(page));
  expect([1000 - alone.x - alone.width, 480 - alone.y - alone.height]).toEqual([26, 22]);
  await press(page, 'confirm-open');
  await animationsSettled(layer(page));
  const dialog = await boxOf(layer(page));
  expect(dialog.x + dialog.width).toBeGreaterThan(alone.x);
  expect(dialog.y + dialog.height).toBeGreaterThan(alone.y);
  expect(await boxOf(toasts(page))).toEqual(alone);
});
