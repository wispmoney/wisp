import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {TODAY, history} from '../../data/test-bank-data.data';
import {expect, rowParts, selectionDock, test, transactionList} from '../../fixtures';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {uncategorizedChip} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 390, height: 844}, hasTouch: true});

async function openHistory(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await bankData({accounts: [{transactions: history()}]});
  const lists = recordQueries(page, /\/bank-transactions$/);
  await page.clock.setFixedTime(TODAY);
  await page.goto('/transactions');
  await expect(transactionList(page).rows).toHaveCount(50);
  return lists;
}

test('the search box shows its whole focus outline, and turning the phone keeps what is being typed', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const header = transactionList(page).phoneHeader;
  await transactionList(page).header.getByRole('button', {name: 'Search', exact: true}).click();
  const search = transactionList(page).search;
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS('outline-style', 'solid');
  expect(
    await search.evaluate((field) => {
      const {outlineWidth, outlineOffset} = getComputedStyle(field);
      return (
        field.getBoundingClientRect().top - parseFloat(outlineWidth) - parseFloat(outlineOffset)
      );
    }),
  ).toBeGreaterThanOrEqual(0);
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
  await search.pressSequentially('rai');
  await page.setViewportSize({width: 844, height: 390});
  await expect(header).toBeHidden();
  await expect(search).toHaveValue('rai');
  await expect(search).toBeFocused();
  await page.clock.resume();
  await search.blur();
  await search.click();
  await page.setViewportSize({width: 390, height: 844});
  await expect(header).toBeVisible();
  await expect(search).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('rai');
});

test('a row held while the search box is open starts picking, and Done brings the header back with the search in force', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
  const lists = await openHistory(page, bankData);
  const list = transactionList(page);
  const toolbar = list.header;
  await toolbar.getByRole('button', {name: 'Search', exact: true}).click();
  await page.keyboard.type('Shop');
  await expect.poll(() => lists.last()?.get('filter[search]')).toBe('Shop');
  await expect(list.search).toBeFocused();

  const cdp = await page.context().newCDPSession(page);
  const held = await boxOf(rowParts(list.rows.nth(1)).open);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      {x: Math.round(held.x + held.width / 2), y: Math.round(held.y + held.height / 2)},
    ],
  });
  await expect(rowParts(list.rows.nth(1)).select).toBeChecked();
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await expect(selectionDock(page).summary).toHaveText('1 selected · -€10.00');

  await selectionDock(page).done.click();
  await expect(toolbar.getByRole('button', {name: 'Search: Shop'})).toBeVisible();
  await expect(toolbar.getByRole('button', {name: 'More', exact: true})).toBeVisible();
  await expect(list.search).toBeHidden();
  await expect(page).toHaveURL(/search=Shop/);
  expect(lists.last()?.get('filter[search]')).toBe('Shop');
});

test('the header holds the search, Filter and sort, and More as 44px buttons in line with the title, with the uncategorized chip between', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const list = transactionList(page);
  const toolbar = list.header;
  const field = list.search;
  const buttons = ['Search', 'Filter and sort', 'More'].map((name) =>
    toolbar.getByRole('button', {name, exact: true}),
  );
  const [titleBox, ...boxes] = await Promise.all([boxOf(list.title), ...buttons.map(boxOf)]);
  for (const button of boxes) {
    expect(button.width, 'a touch target').toBeGreaterThanOrEqual(44);
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(button.y + button.height / 2 - titleBox.y - titleBox.height / 2)).toBeLessThan(
      1,
    );
  }
  for (const [before, after] of [boxes.slice(0, 2), boxes.slice(1, 3)])
    expect(after.x).toBeGreaterThanOrEqual(before.x + before.width);
  await expect(field).toBeHidden();
  expect(await list.title.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  const chip = await boxOf(uncategorizedChip(page));
  expect(Math.abs(chip.y + chip.height / 2 - titleBox.y - titleBox.height / 2)).toBeLessThan(1);
  expect(chip.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
  expect(chip.x + chip.width).toBeLessThanOrEqual(boxes[0].x);
  expect(chip.height).toBeGreaterThanOrEqual(44);
});

test('the search takes the header line while it is typed in, stays in force on a filled Search button, and Close search clears it', async ({
  page,
  bankData,
}) => {
  const lists = await openHistory(page, bankData);
  const list = transactionList(page);
  const toolbar = list.header;
  const field = list.search;
  const buttons = ['Search', 'Filter and sort', 'More'].map((name) =>
    toolbar.getByRole('button', {name, exact: true}),
  );
  await buttons[0].click();
  await expect(field).toBeFocused();
  await expect(buttons[2]).toBeHidden();
  await page.keyboard.type('Shop 12');
  await expect.poll(() => lists.last()?.get('filter[search]')).toBe('Shop 12');
  await field.blur();
  await expect(field).toBeHidden();
  const active = toolbar.getByRole('button', {name: 'Search: Shop 12'});
  await expect(active).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(buttons[2]).toBeVisible();
  await active.click();
  await expect(field).toHaveValue('Shop 12');
  await toolbar.getByRole('button', {name: 'Close search'}).click();
  await expect(field).toBeHidden();
  await expect(page).not.toHaveURL(/search=/);
  await expect(buttons[0]).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('a search closed before it is sent is empty when the search opens again', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const list = transactionList(page);
  const toolbar = list.header;
  const field = list.search;
  const buttons = ['Search', 'Filter and sort', 'More'].map((name) =>
    toolbar.getByRole('button', {name, exact: true}),
  );
  await buttons[0].click();
  await page.keyboard.type('Shop 3');
  await toolbar.getByRole('button', {name: 'Close search'}).click();
  await buttons[0].click();
  await expect(field).toHaveValue('');
  await field.blur();
  await expect(buttons[0]).toBeVisible();
  await expect(page).not.toHaveURL(/search=/);
});

// Safari: leaves focus in the field when a button is tapped, so the field blurs to nothing before the click lands.
async function tapLeavingFocus(button: Locator) {
  await button.evaluate((element) => {
    for (const type of ['pointerdown', 'pointerup'])
      element.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerType: 'touch'}));
    (document.activeElement as HTMLElement).blur();
  });
  await expect(button).toBeVisible();
  await button.dispatchEvent('click');
}

test('on a touch phone, Clear search empties the open search even when the tap leaves focus in the field', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const {header: toolbar, search: field} = transactionList(page);
  await toolbar.getByRole('button', {name: 'Search', exact: true}).click();
  await page.keyboard.type('Shop 12');
  await expect(page).toHaveURL(/search=Shop/);
  await tapLeavingFocus(toolbar.getByRole('button', {name: 'Clear search'}));
  await expect(field).toHaveValue('');
  await expect(page).not.toHaveURL(/search=/);
});

test('on a touch phone, Close search clears and hides the search even when the tap leaves focus in the field', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const {header: toolbar, search: field} = transactionList(page);
  const search = toolbar.getByRole('button', {name: 'Search', exact: true});
  await search.click();
  await field.fill('Shop 12');
  await expect(page).toHaveURL(/search=Shop/);
  await tapLeavingFocus(toolbar.getByRole('button', {name: 'Close search'}));
  await expect(field).toBeHidden();
  await expect(page).not.toHaveURL(/search=/);
  await expect(search).toBeVisible();
});

test('More lists Select and Export this view as 44px items', async ({page, bankData}) => {
  await openHistory(page, bankData);
  const list = transactionList(page);
  const toolbar = list.header;
  const buttons = ['Search', 'Filter and sort', 'More'].map((name) =>
    toolbar.getByRole('button', {name, exact: true}),
  );
  await buttons[2].click();
  await expect(page.getByRole('menuitem')).toHaveText(['Select', 'Export this view']);
  await animationsSettled(page.getByRole('menu'));
  for (const item of await page.getByRole('menuitem').all())
    expect((await boxOf(item)).height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);
});
