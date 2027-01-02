import type {Locator, Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome, toCategorize} from '../../data/home-bank-data.data';
import {expect, home, test, transactionDetails} from '../../fixtures';
import {tabTo} from '../../utils/keyboard';
import {boxOf, expectLoaded, pageScroller} from '../../utils/layout';
import {FOLLOWED, MANUAL, stored} from '../../utils/transaction-correction';

const SHOP = 'Example Corner Shop';
const SHOP_ROWS = [
  toCategorize('2026-10-02', '-12.40', SHOP),
  toCategorize('2026-10-05', '-8.10', SHOP),
  toCategorize('2026-10-07', '-6.30', SHOP),
];
const TOTAL = '€1,115.90';
const READING = /^12 October, €1,115\.90 spent, usual €/;
const NOT_CHOSEN = {category: 'NEEDS_REVIEW', source: 'AI'};

type Hands = {
  press: (control: Locator, position?: {x: number; y: number}) => Promise<void>;
  tick: (control: Locator, position?: {x: number; y: number}) => Promise<void>;
  readDay12: (page: Page) => Promise<void>;
  chooseGroceries: (page: Page) => Promise<void>;
};

async function pointAtDay12(page: Page, press: (x: number, y: number) => Promise<void>) {
  await expect(home(page).figure).toHaveText('€1,135.89');
  await expectLoaded(page);
  const {x, y, width, height} = await boxOf(home(page).chart);
  await press(x + (width * 11) / 30, y + height / 2);
}

const touch: Hands = {
  press: (control, position) => control.tap({position}),
  tick: (control, position) => control.tap({position}),
  readDay12: (page) => pointAtDay12(page, (x, y) => page.touchscreen.tap(x, y)),
  chooseGroceries: (page) => transactionDetails(page).option('Groceries').tap(),
};

const mouse: Hands = {
  press: (control, position) => control.click({position}),
  tick: (control, position) => control.click({position}),
  readDay12: (page) => pointAtDay12(page, (x, y) => page.mouse.click(x, y)),
  chooseGroceries: (page) => transactionDetails(page).option('Groceries').click(),
};

const keyboard: Hands = {
  async press(control) {
    await tabTo(control);
    await control.page().keyboard.press('Enter');
  },
  async tick(control) {
    await tabTo(control);
    await control.page().keyboard.press('Space');
  },
  async readDay12(page) {
    const {chart, figure} = home(page);
    await tabTo(chart);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await tabTo(figure, 'Shift+Tab');
  },
  async chooseGroceries(page) {
    await tabTo(transactionDetails(page).findCategory);
    await page.keyboard.type('groc');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
  },
};

const PHONE = {width: 390, height: 844};
const AWAY_FROM_LAST_PRESS = {x: 24, y: 16};
const DESKTOP = {width: 1280, height: 900};

test.use({timezoneId: 'Europe/Amsterdam'});

for (const {how, hands, viewport, hasTouch} of [
  {how: 'by touch on a phone', hands: touch, viewport: PHONE, hasTouch: true},
  {how: 'with a mouse on a desktop', hands: mouse, viewport: DESKTOP, hasTouch: false},
  {how: 'by keyboard alone at phone width', hands: keyboard, viewport: PHONE, hasTouch: false},
  {how: 'by keyboard alone on a desktop', hands: keyboard, viewport: DESKTOP, hasTouch: false},
])
  test.describe(how, () => {
    test.use({viewport, hasTouch});

    test('an earlier day opens the transactions behind its figure, one is corrected with one of two similar ones and undone, and Back returns to the same day, account, scroll position and focus', async ({
      page,
      bankData,
    }) => {
      test.slow();
      await page.clock.setFixedTime(OCTOBER_NOW);
      const [current, savings] = lateSavingsHome();
      current.accounts[0].transactions!.push(...SHOP_ROWS);
      const {bankAccounts} = await bankData(current);
      await bankData(savings);
      const shop = bankAccounts[0].transactionIds.slice(-3);
      await page.goto('/');

      const {chart, figure, heldBack, scopeBand} = home(page);
      await hands.press(heldBack.getByRole('button', {name: 'Leave out Savings'}));
      await expect(scopeBand).toContainText('Current account');
      await hands.readDay12(page);
      await expect(chart).toHaveAttribute('aria-valuetext', READING);
      await expect(figure).toHaveText(TOTAL);
      const scrolled = await pageScroller(page).evaluate((scroller) => {
        scroller.scrollTop = 40;
        return scroller.scrollTop;
      });
      await hands.press(figure);

      await expect(page).toHaveURL(/\/transactions\?/);
      const opened = new URL(page.url()).searchParams;
      expect({
        date: JSON.parse(opened.get('date')!) as unknown,
        cashFlows: JSON.parse(opened.get('cashFlows')!) as unknown,
        filters: [...opened.keys()].sort(),
      }).toEqual({
        date: {from: '2026-10-01', to: '2026-10-12'},
        cashFlows: ['SPENDING'],
        filters: ['bankAccountIds', 'cashFlows', 'date'],
      });
      const main = page.locator('main');
      const total = main.getByText(`10 transactions · Spent ${TOTAL}`);
      await expect(total).toBeVisible();
      await expect(main.getByText('Alex Example', {exact: true})).toHaveCount(0);

      const details = transactionDetails(page);
      const rows = main.getByRole('listitem', {includeHidden: true}).filter({hasText: SHOP});
      await hands.press(rows.filter({hasText: '-€12.40'}).getByRole('button', {name: SHOP}));
      await hands.press(details.category, AWAY_FROM_LAST_PRESS);
      await hands.chooseGroceries(page);
      await hands.tick(
        details.similar.getByRole('checkbox', {name: /-€8\.10/}),
        AWAY_FROM_LAST_PRESS,
      );
      await hands.press(details.button('Update 2 transactions'));
      await expect(details.category).toHaveText('2 updatedGroceries');
      await expect(rows).toContainText(['Uncategorized', 'Groceries', 'Groceries']);
      expect(await stored(page, shop)).toEqual([MANUAL, FOLLOWED, NOT_CHOSEN]);
      await expect(total).toBeVisible();

      await hands.press(details.undo);
      await expect(details.category).toHaveText('UndoneChoose a category');
      await expect(rows).toContainText(['Uncategorized', 'Uncategorized', 'Uncategorized']);
      expect(await stored(page, shop)).toEqual([NOT_CHOSEN, NOT_CHOSEN, NOT_CHOSEN]);
      await expect(total).toBeVisible();
      await hands.press(details.close);
      await expect(details.root).toBeHidden();

      await page.goBack();
      await expect(chart).toHaveAttribute('aria-valuetext', READING);
      await expect(scopeBand).toContainText('Current account');
      await expect(figure).toBeFocused();
      await expect
        .poll(() => pageScroller(page).evaluate(({scrollTop}) => scrollTop))
        .toBe(scrolled);
    });
  });
