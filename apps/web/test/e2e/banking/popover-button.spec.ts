import type {Locator, Page} from '@playwright/test';

import {TODAY, history} from '../../data/test-bank-data.data';
import {expect, filterPanel, test} from '../../fixtures';
import {runClock} from '../../utils/clock';
import {animationsSettled, boxOf} from '../../utils/layout';

test.use({timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({page, bankData}) => {
  await bankData({accounts: [{name: 'Example Current', transactions: history()}]});
  await page.clock.setFixedTime(TODAY);
});

const PAST_A_DOUBLE_PRESS = 1_000;

type Press = (page: Page, x: number, y: number) => Promise<void>;

const POINTERS: [name: string, hasTouch: boolean, press: Press][] = [
  ['mouse', false, (page, x, y) => page.mouse.click(x, y)],
  ['touch', true, (page, x, y) => page.touchscreen.tap(x, y)],
];

async function expectClosed(page: Page, layer: Locator, button: Locator) {
  await expect(layer).toBeHidden();
  await animationsSettled(page.locator('body'));
  await expect(layer).toBeHidden();
  await expect(button).toBeFocused();
}

for (const [name, hasTouch, press] of POINTERS)
  test.describe(`by ${name}`, () => {
    test.use({hasTouch});

    test('at 1440px a second press on Filters closes its pop-up, also from an open filter, and focus ends on the button', async ({
      page,
    }) => {
      await page.setViewportSize({width: 1440, height: 900});
      await page.goto('/transactions');
      const {trigger, root, heading, facet} = filterPanel(page);
      const {x, y, width, height} = await boxOf(trigger);
      const pressButton = () => press(page, x + width / 2, y + height / 2);
      await pressButton();
      await expect(heading('Filters')).toBeFocused();
      await animationsSettled(root);
      await runClock(page, PAST_A_DOUBLE_PRESS);
      await pressButton();
      await expectClosed(page, root, trigger);

      await pressButton();
      await facet('Category').click();
      await expect(heading('Category')).toBeFocused();
      await animationsSettled(root);
      await runClock(page, PAST_A_DOUBLE_PRESS);
      await pressButton();
      await expectClosed(page, root, trigger);
    });

    test('at 390px a press beside the Filters sheet closes it, and focus ends on the button', async ({
      page,
    }) => {
      await page.setViewportSize({width: 390, height: 844});
      await page.goto('/transactions');
      const {trigger, root, heading} = filterPanel(page);
      await trigger.click();
      await expect(heading('Filters')).toBeFocused();
      await animationsSettled(root);
      const {y: above} = await boxOf(root);
      await press(page, 195, above / 2);
      await expectClosed(page, root, trigger);
    });
  });

for (const key of ['Enter', 'Space'])
  test(`at 1440px ${key} on the button of the open Filters pop-up closes it, and focus stays on the button`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    const {trigger, root, heading} = filterPanel(page);
    await trigger.press(key);
    await expect(heading('Filters')).toBeFocused();
    await page.getByRole('button', {name: /^Filters/, includeHidden: true}).press(key);
    await expectClosed(page, root, trigger);
  });
