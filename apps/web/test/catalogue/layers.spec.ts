import {type Locator, type Page, expect, test} from '@playwright/test';

import {expectAccessible} from '../utils/accessibility';
import {openCatalogue as openSections} from '../utils/catalogue';
import {tabTo} from '../utils/keyboard';
import {recordLayer, settledLayerFrames} from '../utils/layer-frames';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  dragFingerDown,
  expectOwnFonts,
  expectPressableAcross44px,
  outOfReach,
  swipeDrawerDown,
} from '../utils/layout';
import {expectPointers} from '../utils/mouse-pointer';
import {toasts} from '../utils/toasts';

const PHONE = {width: 390, height: 844};
const WIDE = {width: 1280, height: 900};

const SECTIONS = [
  'choices',
  'select-fields',
  'failures',
  'layers',
  'menus',
  'dialogs',
  'tooltips',
  'notices',
];
const openCatalogue = (page: Page, theme?: 'light' | 'dark') =>
  openSections(page, {sections: SECTIONS, theme});

const layer = (page: Page) => page.locator('[data-layer]');
const title = (page: Page) => layer(page).getByRole('heading', {level: 2});

async function pressAndWatch(page: Page, sample: string) {
  const opener = page.locator(`[data-sample="${sample}"]`);
  await expect(layer(page)).toHaveCount(0);
  await opener.evaluate((element) => element.scrollIntoView({block: 'center'}));
  await recordLayer(page);
  await opener.evaluate((element) =>
    (element.matches('button') ? element : element.querySelector('button')!).click(),
  );
  return settledLayerFrames(page);
}

const entryOf = ({top, opacity}: {top: number; opacity: number}, height: number) => {
  if (top >= height) return 'from below';
  return opacity < 0.1 ? 'unseen' : 'in place';
};

const DIALOG_OPENERS = ['dialog-open', 'confirm-open'];
const LAYER_OPENERS = [
  ...['filters-open', 'tall-open', 'above-open', 'panel-row-shop', 'menu-open', 'select'],
  ...['select-field', 'select-field-long', ...DIALOG_OPENERS],
];
const comes = (opener: string, width: string) =>
  width === 'phone' && !DIALOG_OPENERS.includes(opener) ? 'from below' : 'unseen';

const widest: Record<string, number> = {phone: PHONE.width, wide: 1440};

async function expectPanelFitsAtLargeText(page: Page, width: number) {
  if (width < 1000) return;
  await page.locator('[data-sample="panel-row-long"]').click();
  await expect(layer(page)).toHaveAttribute('data-layer', 'panel');
  await atLargeText(page, async () => {
    const box = await boxOf(layer(page));
    expect(box.x + box.width, 'the panel stays on screen').toBeLessThanOrEqual(width);
    const sideways = await layer(page).evaluate((element) =>
      [...element.querySelectorAll('*')].some(
        (part) =>
          ['auto', 'scroll'].includes(getComputedStyle(part).overflowX) &&
          part.scrollWidth > part.clientWidth,
      ),
    );
    expect(sideways, 'nothing in the panel scrolls sideways').toBe(false);
  });
  await page.keyboard.press('Escape');
}

async function swipeUntilNearTop(page: Page, last: Locator, from: {x: number; y: number}) {
  for (let i = 0; i < 6 && !((await last.isVisible()) && (await boxOf(last)).y < 700); i++)
    await dragFingerDown(page, from, -400);
}

const noticeWidths: Record<string, number[]> = {phone: [PHONE.width, 320], wide: [WIDE.width]};

test('a press where the button of an open popover is closes it from its second step too', async ({
  page,
}) => {
  await page.setViewportSize(WIDE);
  await openCatalogue(page);
  const opener = page.locator('[data-sample="filters-open"]');
  await opener.click();
  await layer(page).locator('[data-sample="filters-category"]').click();
  await expect(title(page)).toHaveText('Category');
  await animationsSettled(layer(page));
  const {x, y, width, height} = await boxOf(opener);
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(layer(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
});

for (const [name, viewport] of Object.entries({phone: PHONE, wide: WIDE})) {
  test.describe(`on a ${name} screen`, () => {
    test.use({viewport});

    test('filters open by keyboard, step into categories, and close one layer at a time with Escape and Back', async ({
      page,
    }) => {
      await openCatalogue(page);
      const opener = page.locator('[data-sample="filters-open"]');
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(title(page)).toHaveText('Filters');
      await expect(title(page)).toBeFocused();
      await layer(page).getByRole('button', {name: 'June'}).focus();
      await page.keyboard.press('Enter');
      const from = layer(page).getByLabel('From');
      await expect(from).toHaveValue('2026-06-01');

      const category = layer(page).locator('[data-sample="filters-category"]');
      await category.focus();
      await page.keyboard.press('Enter');
      await expect(title(page)).toHaveText('Category');
      await expect(title(page)).toBeFocused();
      await expect(layer(page).getByLabel('Category', {exact: true})).toHaveAttribute(
        'tabindex',
        '0',
      );
      for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
      await expect(layer(page).getByRole('combobox', {name: 'Find category'})).toBeFocused();
      await page.keyboard.type('groc');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(layer(page).getByRole('option', {name: 'Groceries'})).toHaveAttribute(
        'aria-selected',
        'true',
      );

      await page.keyboard.press('Escape');
      await expect(title(page)).toHaveText('Filters');
      await expect(category).toHaveText('Category · 1 chosen');
      await expect(category).toBeFocused();
      await expect(from).toHaveValue('2026-06-01');
      await layer(page).getByLabel('Note contains').click();
      await layer(page).getByRole('button', {name: 'June'}).click();
      await page.goForward();
      await expect(title(page)).toHaveText('Category');
      await page.keyboard.press('Escape');
      await expect(title(page)).toHaveText('Filters');
      await expect(category).toBeFocused();

      await layer(page).getByRole('button', {name: 'Close'}).click();
      await expect(layer(page)).toHaveCount(0);
      await page.goForward();
      await expect(title(page)).toHaveText('Filters');
      await page.goForward();
      await expect(title(page)).toHaveText('Category');
      await page.keyboard.press('Escape');
      await expect(title(page)).toHaveText('Filters');
      await expect(category).toBeFocused();
      await layer(page).getByRole('button', {name: 'Reset'}).click();
      await expect(from).toHaveValue('');
      await expect(category).toHaveText('Category · Any');

      await page.goBack();
      await expect(layer(page)).toHaveCount(0);
      await expect(opener).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(title(page)).toHaveText('Filters');
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press('Tab');
        expect(
          await layer(page).evaluate((element) => element.contains(document.activeElement)),
          'focus stays in the open layer',
        ).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
      await expect(opener).toBeFocused();
    });

    test('a layer open across a reload closes with one press and Back leaves it closed', async ({
      page,
    }) => {
      await openCatalogue(page);
      await page.locator('[data-sample="filters-open"]').click();
      await layer(page).locator('[data-sample="filters-category"]').click();
      await expect(title(page)).toHaveText('Category');
      await page.reload();
      await expect(page.locator('[data-sample="filters-open"]')).toBeVisible();
      await page.locator('[data-sample="filters-open"]').click();
      await layer(page).getByRole('button', {name: 'Close'}).click();
      await expect(layer(page)).toHaveCount(0);
      await page.goBack();
      await expect(page.locator('[data-sample="filters-open"]')).toBeVisible();
      await expect(layer(page)).toHaveCount(0);
    });

    for (const opener of LAYER_OPENERS)
      test(`the layer of ${opener} moves in from its first frame, each time it opens, with focus inside`, async ({
        page,
      }) => {
        await openCatalogue(page);
        for (const time of ['first', 'second']) {
          const frames = await pressAndWatch(page, opener);
          const last = frames[frames.length - 1];
          const what = `${time} time`;
          expect(entryOf(frames[0], viewport.height), what).toBe(comes(opener, name));
          expect(last.opacity, what).toBe(1);
          expect(last.top, what).toBeLessThan(viewport.height);
          expect(
            await layer(page).evaluate((element) => element.contains(document.activeElement)),
            `${what}, holds the focus`,
          ).toBe(true);
          await page.keyboard.press('Escape');
        }
      });

    test('a layer that the page opens with is in place from its first frame, with focus inside', async ({
      page,
    }) => {
      await openCatalogue(page);
      const frames = await pressAndWatch(page, 'already-open');
      const inWindow = frames.filter(({top}) => top >= 0);
      expect(new Set(inWindow.map(({top}) => top)).size, 'places').toBe(1);
      expect(entryOf(inWindow[0], viewport.height)).toBe('in place');
      expect(new Set(inWindow.map(({opacity}) => opacity))).toEqual(new Set([1]));
      await expect(title(page)).toBeFocused();
    });

    test('the actions menu chooses by keyboard and returns focus to its button', async ({page}) => {
      await openCatalogue(page);
      const opener = page.locator('[data-sample="menu-open"]');
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(layer(page)).toHaveAccessibleName('Actions');
      const oldest = layer(page).getByRole(name === 'wide' ? 'menuitemradio' : 'button', {
        name: 'Oldest',
      });
      await oldest.focus();
      await page.keyboard.press('Enter');
      await expect(layer(page)).toHaveCount(0);
      await expect(opener).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(
        layer(page).getByRole(name === 'wide' ? 'menuitemradio' : 'button', {name: 'Oldest'}),
      ).toHaveAttribute(name === 'wide' ? 'aria-checked' : 'aria-pressed', 'true');
      await expect(
        layer(page).getByRole(name === 'wide' ? 'menuitem' : 'button', {
          name: 'Undo last bulk edit',
        }),
      ).toBeDisabled();
      await page.goBack();
      await expect(layer(page)).toHaveCount(0);
      await expect(opener).toBeFocused();
    });

    test('deleting asks first, keeps focus inside, and only the confirm button deletes', async ({
      page,
    }) => {
      await openCatalogue(page);
      const opener = page.locator('[data-sample="dialog-open"]');
      const dialog = page.getByRole('alertdialog', {name: 'Delete this account?'});
      const deleted = toasts(page).filter({hasText: 'Account deleted'});
      await opener.click();
      await expect(dialog).toBeVisible();
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        expect(
          await dialog.evaluate((element) => element.contains(document.activeElement)),
          'focus stays in the dialog',
        ).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();

      await opener.click();
      await dialog.getByRole('button', {name: 'Cancel'}).click();
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();

      await opener.click();
      await page.goBack();
      await expect(dialog).toHaveCount(0);
      await expect(deleted).toBeHidden();

      await opener.click();
      await dialog.getByRole('button', {name: 'Delete account'}).click();
      await expect(dialog).toHaveCount(0);
      await expect(deleted).toBeVisible();
    });

    test('a dialog taller than the window scrolls to its buttons by wheel', async ({page}) => {
      await page.setViewportSize({width: viewport.width, height: 150});
      await openCatalogue(page);
      await page.locator('[data-sample="dialog-open"]').click();
      const dialog = page.getByRole('alertdialog', {name: 'Delete this account?'});
      const confirm = dialog.getByRole('button', {name: 'Delete account'});
      await animationsSettled(dialog);
      await expect(confirm).not.toBeInViewport({ratio: 1});
      const box = await boxOf(dialog);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 400);
      await expect(confirm).toBeInViewport({ratio: 1});
    });

    for (const width of noticeWidths[name])
      test(`at ${width}px a notice stands aside while a sheet or popover is open, so every action in it can be pressed`, async ({
        page,
      }) => {
        await page.setViewportSize({...viewport, width});
        await openCatalogue(page);
        await page.locator('[data-sample="notice-open"]').click();
        const notice = toasts(page);
        await expect(notice).toBeVisible();
        await page.locator('[data-sample="filters-open"]').click();
        await expect(layer(page)).toBeVisible();
        await expect(notice).toBeHidden();
        await animationsSettled(layer(page));
        await expect(layer(page).locator('footer button').last()).toBeInViewport({ratio: 1});
        await layer(page).locator('footer button').last().click({trial: true});
        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(0);
        await expect(notice).toBeVisible();

        await page.locator('[data-sample="filters-open"]').click();
        await expect(layer(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await page.locator('[data-sample="menu-open"]').dispatchEvent('click');
        await expect(layer(page).last()).toHaveAccessibleName('Actions');
        await expect(layer(page)).toHaveCount(1);
        await expect(notice).toBeHidden();
        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(0);
        await expect(notice).toBeVisible();
      });

    test('every layer and notice draws its text in its own font', async ({page}) => {
      await openCatalogue(page);
      for (const opener of [
        'filters-open',
        'tall-open',
        'above-open',
        'menu-open',
        'select',
        'dialog-open',
      ]) {
        await page.locator(`[data-sample="${opener}"]`).click();
        await expect(layer(page)).toBeVisible();
        await expectOwnFonts(layer(page));
        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(0);
      }
      await page.locator('[data-sample="notice-open"]').click();
      await expectOwnFonts(toasts(page));
    });

    test('a layer that opens above its button is centred over it from 1000 px, and a sheet below', async ({
      page,
    }) => {
      await openCatalogue(page);
      const opener = page.locator('[data-sample="above-open"]');
      await opener.click();
      await animationsSettled(layer(page));
      const [button, popup] = await Promise.all([boxOf(opener), boxOf(layer(page))]);
      const placed = {
        gap: Math.round(button.y - popup.y - popup.height),
        offCentre: Math.round(popup.x + popup.width / 2 - button.x - button.width / 2),
        width: popup.width,
        toBottom: Math.round(viewport.height - popup.y - popup.height),
      };
      const expected = {
        phone: {offCentre: 0, width: 390, toBottom: 0},
        wide: {gap: 10, offCentre: 0, width: 370},
      };
      expect(placed).toMatchObject(expected[name as keyof typeof expected]);
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
    });

    for (const width of [320, widest[name]])
      test(`open layers fit at 150% text at ${width}px without scrolling sideways`, async ({
        page,
      }) => {
        await page.setViewportSize({width, height: viewport.height});
        await openCatalogue(page);
        await expectPanelFitsAtLargeText(page, width);
        await page.locator('[data-sample="filters-open"]').click();
        await layer(page).locator('[data-sample="filters-category"]').click();
        await atLargeText(page, async () => {
          for (let i = 0; i < 12; i++) {
            await page.keyboard.press('Tab');
            const shifted = await layer(page).evaluate((element) =>
              [element, ...element.querySelectorAll('*')].some((part) => part.scrollLeft !== 0),
            );
            expect(shifted, 'nothing in the layer scrolls sideways').toBe(false);
          }
          const box = await boxOf(layer(page));
          expect(box.x + box.width, 'the layer stays on screen').toBeLessThanOrEqual(width);
        });
      });

    test('a notice with Undo leaves after 6 seconds, and waits while the pointer or keyboard focus is on it', async ({
      page,
    }) => {
      await page.clock.install();
      await openCatalogue(page);
      await page.clock.pauseAt(Date.now() + 1_000);
      const opener = page.locator('[data-sample="notice-open"]');
      const notice = toasts(page);
      await opener.click();
      await page.mouse.move(0, 0);
      await expect(notice).toHaveText(/12 transactions changed to Groceries/);
      await page.clock.runFor(5_900);
      await expect(notice).toBeVisible();
      await page.clock.runFor(200);
      await expect(notice).toBeHidden();

      await opener.click();
      await notice.hover();
      await page.clock.runFor(10_000);
      await expect(notice).toBeVisible();
      await page.mouse.move(0, 0);
      await page.clock.runFor(6_100);
      await expect(notice).toBeHidden();

      await opener.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('F6');
      await page.clock.runFor(10_000);
      await expect(notice).toBeVisible();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(notice.getByRole('button', {name: 'Undo'})).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(notice).toHaveText(/Change undone/);
    });

    for (const theme of ['light', 'dark'] as const)
      test(`open layers meet WCAG 2.2 AA in the ${theme} theme`, async ({page}) => {
        test.slow();
        await openCatalogue(page, theme);
        for (const opener of ['filters-open', 'menu-open', 'select']) {
          await page.locator(`[data-sample="${opener}"]`).click();
          await expect(layer(page)).toBeVisible();
          await expectAccessible(page);
          await page.keyboard.press('Escape');
          await expect(layer(page)).toHaveCount(0);
        }
        await page.locator('[data-sample="dialog-open"]').click();
        await expectAccessible(page);
        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(0);
        await page.locator('[data-sample="tooltip-open"]').hover();
        await expect(page.locator('[data-layer="tooltip"]')).toBeVisible();
        await expectAccessible(page);
        await page.locator('[data-sample="notice-open"]').click();
        await expect(toasts(page)).toBeVisible();
        await expectAccessible(page);
        await page.mouse.move(0, 0);
      });
  });
}

for (const [name, viewport] of Object.entries({phone: PHONE, wide: WIDE})) {
  test(`${name}: the pointer is a hand on every working part, and an arrow on one that is off or busy`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openSections(page);
    await expectPointers(page, {working: 100, off: 10});
  });
}

for (const [name, viewport] of Object.entries({phone: PHONE, wide: WIDE}))
  test(`${name}: a layer held open stays through Escape, a press outside and Close, and goes once it is let go`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openCatalogue(page);
    const opener = page.locator('[data-sample="locked-layer-open"]');
    await opener.click();
    await animationsSettled(layer(page));
    const close = layer(page).getByRole('button', {name: 'Close'});
    await expect(close).toHaveAttribute('aria-disabled', 'true');
    await close.dispatchEvent('click');
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await expect(layer(page)).toHaveCount(1);
    await expect(layer(page)).not.toHaveAttribute('data-ending-style');
    await layer(page).getByRole('button', {name: 'The answer arrives'}).click();
    await expect(layer(page)).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

test('the pointer is a hand on every working part of an open layer', async ({page}) => {
  await page.setViewportSize(WIDE);
  await openCatalogue(page);
  for (const opener of ['filters-open', 'menu-open', 'select', 'dialog-open']) {
    await page.locator(`[data-sample="${opener}"]`).click();
    await expect(layer(page)).toBeVisible();
    await expectPointers(page, {working: 2});
    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);
  }
});

test("choosing from a searchable list keeps choices that the list doesn't show", async ({page}) => {
  await openCatalogue(page);
  const chosen = page.locator('[data-sample="search-list-chosen"]');
  await expect(chosen).toContainText(/Groceries.*Travel|Travel.*Groceries/);
  await page
    .locator('[data-sample="search-list"]')
    .getByRole('option', {name: 'Eating out'})
    .click();
  for (const name of ['Groceries', 'Travel', 'Eating out'])
    await expect(chosen).toContainText(name);
});

for (const [sample, top, side] of [
  ['filters-open', 100, 'below'],
  ['filters-open', 470, 'above'],
  ['above-open', 470, 'above'],
  ['above-open', 60, 'below'],
  ['menu-open', 300, 'below'],
  ['menu-open', 470, 'above'],
] as const)
  test(`${sample} at ${top}px opens ${side} its button and keeps its near edge while its content grows and shrinks`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 1040, height: 620});
    await openCatalogue(page);
    const opener = page.locator(`[data-sample="${sample}"]`);
    await opener.evaluate(
      (element, top) => scrollBy(0, element.getBoundingClientRect().top - top),
      top,
    );
    await opener.click();
    await animationsSettled(layer(page));
    const button = await boxOf(opener);
    // Base UI: puts a popup's top on a whole pixel, up to half a pixel from its exact place.
    const offPlace = async () => {
      const {y, height} = await boxOf(layer(page));
      const gap = {below: y - button.y - button.height, above: button.y - y - height}[side];
      return Math.abs(gap - 10);
    };
    expect(await offPlace()).toBeLessThanOrEqual(0.5);
    for (const height of [900, 20, 900]) {
      await layer(page).evaluate((popup, height) => {
        const scroller = popup.querySelector('[data-sample-room]') ?? document.createElement('div');
        scroller.setAttribute('data-sample-room', '');
        scroller.setAttribute('style', `height: ${height}px`);
        popup.querySelector('h2')!.closest('header')!.nextElementSibling!.append(scroller);
      }, height);
      await animationsSettled(layer(page));
      expect(await offPlace(), `with ${height}px more`).toBeLessThanOrEqual(0.5);
      await expect(layer(page).locator('h2')).toBeInViewport({ratio: 1});
    }
  });

for (const height of [290, 310, 350, 380])
  test(`in a window ${height}px high, everything in a popover can be reached and pressed`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 1040, height});
    await openCatalogue(page);
    for (const opener of ['filters-open', 'menu-open']) {
      await page.locator(`[data-sample="${opener}"]`).click();
      await animationsSettled(layer(page));
      const controls = layer(page).locator('button:enabled, input:not([type="hidden"])');
      await expect(controls).not.toHaveCount(0);
      expect(await outOfReach(controls), opener).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
    }
  });

test.describe('on a wide screen with a side panel', () => {
  test.use({viewport: WIDE});

  test('a transaction opens in the panel, starts fresh for another row, and Back closes it', async ({
    page,
  }) => {
    await openCatalogue(page);
    const shop = page.locator('[data-sample="panel-row-shop"]');
    await shop.click();
    await expect(layer(page)).toHaveAttribute('data-layer', 'panel');
    await expect(title(page)).toBeFocused();
    await layer(page).getByLabel('Note').fill('Birthday present');

    await page.locator('[data-sample="panel-row-transit"]').click();
    await expect(layer(page).getByLabel('Note')).toHaveValue('');

    await page.goBack();
    await expect(layer(page)).toHaveCount(0);
    await expect(page.locator('[data-sample="panel-row-transit"]')).toBeFocused();

    await shop.click();
    const note = layer(page).getByLabel('Note');
    const field = await boxOf(note.locator('..'));
    await page.mouse.click(field.x + 4, field.y + field.height / 2);
    await expect(note, 'pressing the field padding types into it').toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);

    await shop.click();
    await page.locator('[data-sample="panel-row-cafe"]').focus();
    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);
  });

  test('Back closes a select opened over the panel and leaves the panel open', async ({page}) => {
    await openCatalogue(page);
    await page.locator('[data-sample="panel-row-shop"]').click();
    await expect(layer(page)).toHaveAttribute('data-layer', 'panel');
    await page.locator('[data-sample="select"] button').click();
    const menu = page.locator('[data-layer="menu"]');
    await expect(menu).toBeVisible();
    await page.goBack();
    await expect(menu).toHaveCount(0);
    await expect(page.locator('[data-layer="panel"]')).toBeVisible();
  });
});

async function fingerDown(page: Page, at: {x: number; y: number}) {
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [at]});
  return {
    async moveTo(y: number) {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{x: at.x, y}],
      });
      await page.evaluate(() => new Promise(requestAnimationFrame));
    },
    async lift() {
      await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
      await touch.detach();
    },
  };
}

test.describe('on a touch phone', () => {
  test.use({viewport: PHONE, hasTouch: true, isMobile: true});

  test('a sheet follows the finger, scrolls inside, keeps its action above the keyboard, and swipes back one step at a time', async ({
    page,
  }) => {
    test.slow();
    await openCatalogue(page);
    await page.locator('[data-sample="filters-open"]').tap();
    await animationsSettled(layer(page));
    const resting = await boxOf(layer(page));
    const finger = await fingerDown(page, {x: resting.x + resting.width / 2, y: resting.y + 20});
    for (let y = resting.y + 30; y <= resting.y + 140; y += 10) await finger.moveTo(y);
    const held = await boxOf(layer(page));
    await finger.moveTo(resting.y + 20);
    await finger.lift();
    expect(held.y - resting.y, 'the sheet moves no further than the finger').toBeLessThanOrEqual(
      120,
    );
    expect(held.y - resting.y, 'the sheet moves with the finger').toBeGreaterThan(60);
    await expect(title(page)).toHaveText('Filters');

    await layer(page).locator('[data-sample="filters-category"]').tap();
    await expect(title(page)).toHaveText('Category');
    await expectPressableAcross44px(layer(page));

    const pageScroll = await page.evaluate(() => scrollY);
    const list = layer(page).getByRole('listbox', {name: 'Find category'});
    const last = list.getByRole('option').last();
    const listBox = await boxOf(list);
    await swipeUntilNearTop(page, last, {x: listBox.x + listBox.width / 2, y: 650});
    await expect(last).toBeInViewport({ratio: 1});
    expect(await page.evaluate(() => scrollY), 'the page behind stays put').toBe(pageScroll);
    await expectPressableAcross44px(layer(page));

    await animationsSettled(layer(page));
    const top = await boxOf(layer(page));
    await dragFingerDown(page, {x: top.x + top.width / 2, y: top.y + 12}, top.height * 0.6);
    await expect(title(page)).toHaveText('Filters');
    const action = layer(page).getByRole('button', {name: 'Show 6 transactions'});
    await layer(page).getByLabel('Note contains').tap();
    await page.evaluate(() => {
      Object.defineProperty(VisualViewport.prototype, 'height', {get: () => 420});
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });
    await expect
      .poll(
        async () => {
          const box = await boxOf(action);
          return box.y + box.height;
        },
        {message: 'the action sits above the keyboard'},
      )
      .toBeLessThanOrEqual(420);
    await page.evaluate(() => {
      Object.defineProperty(VisualViewport.prototype, 'height', {get: () => innerHeight});
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });

    await swipeDrawerDown(page, layer(page));
  });

  test('a dialog taller than the window scrolls to its buttons by touch, and a pull past its top stays in it', async ({
    page,
  }) => {
    await page.setViewportSize({width: PHONE.width, height: 150});
    await openCatalogue(page);
    await page.locator('[data-sample="dialog-open"]').tap();
    const dialog = page.getByRole('alertdialog', {name: 'Delete this account?'});
    const confirm = dialog.getByRole('button', {name: 'Delete account'});
    await animationsSettled(dialog);
    await expect(confirm).not.toBeInViewport({ratio: 1});
    const box = await boxOf(dialog);
    await dragFingerDown(page, {x: box.x + box.width / 2, y: box.y + box.height / 2}, -60);
    await expect(confirm).toBeInViewport({ratio: 1});
    await expect(dialog.getByRole('group', {name: 'Delete this account?'})).toHaveCSS(
      'overscroll-behavior-y',
      'contain',
    );
  });

  test('with a keyboard on a touch screen, the dialog draws the outline of its confirm button outside the fill', async ({
    page,
  }) => {
    await openCatalogue(page);
    await page.locator('[data-sample="dialog-open"]').tap();
    const dialog = page.getByRole('alertdialog', {name: 'Delete this account?'});
    const confirm = dialog.getByRole('button', {name: 'Delete account'});
    await animationsSettled(dialog);
    await tabTo(confirm);
    const outline = await confirm.evaluate((button) => {
      const {outlineStyle, outlineOffset} = getComputedStyle(button, '::after');
      return {outlineStyle, outlineOffset};
    });
    expect(outline).toEqual({outlineStyle: 'solid', outlineOffset: '2px'});
  });

  test('a draft stays as the screen widens from sheet to panel and back', async ({page}) => {
    await openCatalogue(page);
    await page.locator('[data-sample="panel-row-shop"]').tap();
    await expect(title(page)).toHaveText('Transaction');
    await expect(layer(page)).toHaveAttribute('data-layer', 'sheet');
    await layer(page).getByLabel('Note').fill('Birthday present');

    await animationsSettled(layer(page));
    const moved = await page.evaluateHandle(() => {
      const starts: string[] = [];
      document.addEventListener('transitionrun', ({target}) => {
        const kind = (target as Element).getAttribute('data-layer');
        if (kind) starts.push(kind);
      });
      return starts;
    });
    await page.setViewportSize(WIDE);
    await expect(layer(page)).toHaveAttribute('data-layer', 'panel');
    await expect(layer(page).getByLabel('Note')).toHaveValue('Birthday present');
    await layer(page).getByLabel('Note').fill('Birthday present for Example Person');

    await page.setViewportSize(PHONE);
    await expect(layer(page)).toHaveAttribute('data-layer', 'sheet');
    await expect(layer(page).getByLabel('Note')).toHaveValue('Birthday present for Example Person');
    await animationsSettled(layer(page));
    expect(await moved.jsonValue(), 'the open layer does not move in again').toEqual([]);
  });
});

test.describe('with reduced motion', () => {
  test.use({viewport: PHONE, reducedMotion: 'reduce'});

  for (const [name, viewport] of Object.entries({phone: PHONE, wide: WIDE}))
    for (const opener of LAYER_OPENERS)
      test(`at ${name} width the layer of ${opener} is there at once and leaves without moving`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await openCatalogue(page);
        const frames = await pressAndWatch(page, opener);
        const inWindow = frames.filter(({top}) => top >= 0);
        expect(new Set(inWindow.map(({top}) => top)).size, 'places').toBe(1);
        expect(new Set(inWindow.map(({opacity}) => opacity))).toEqual(new Set([1]));
        expect(
          await layer(page).evaluate((element) => getComputedStyle(element).transitionDuration),
        ).toMatch(/^0s(, 0s)*$/);
        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(0);
      });
});
