import type {Locator, Page} from '@playwright/test';
import type {
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {TODAY, history} from '../../data/test-bank-data.data';
import {
  expect,
  filterPanel,
  rowParts,
  selectionDock,
  test,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {animationsSettled, boxOf, contentBox, isRound, pageScroller} from '../../utils/layout';

const SAVINGS_IBAN = 'NL91ABNA0417164300';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

test.use({timezoneId: 'Europe/Amsterdam'});

function recordBulkWrites(page: Page) {
  const writes: unknown[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'PATCH' &&
      new URL(request.url()).pathname.endsWith('/bank-transactions/bulk-category')
    )
      writes.push(request.postDataJSON());
  });
  return writes;
}

async function openList(page: Page, transactions: TestBankTransactionInput[], bankData: BankData) {
  const data = await bankData({accounts: [{transactions}, {iban: SAVINGS_IBAN}]});
  await page.clock.setFixedTime(TODAY);
  await page.goto('/transactions');
  await expect(transactionList(page).rows).toHaveCount(50);
  return data.bankAccounts[0].transactionIds;
}

const startSelecting = (page: Page) =>
  page.getByRole('main').getByRole('button', {name: 'Select', exact: true}).click();

const bulkTagSheet = (page: Page) =>
  page.getByRole('dialog').filter({has: page.getByRole('heading', {name: /^Tag \d/})});

async function pickingOnDesktop(page: Page, bankData: BankData) {
  const rows = history();
  const day = ['2026-11-10', '2026-11-09', '2026-11-08', '2026-11-07', '2026-11-06', '2026-11-05'];
  for (const [index, bookingDate] of day.entries()) rows[index] = {...rows[index], bookingDate};
  rows[1] = {...rows[1], counterpartyIban: SAVINGS_IBAN};
  rows[2] = {...rows[2], currency: 'USD', instructedAmount: '9.00', instructedCurrency: 'EUR'};
  rows[4] = {...rows[4], leftOutOfTotals: true};
  rows[5] = {...rows[5], currency: 'GBP', amount: '-10.00'};
  const writes = recordBulkWrites(page);
  await page.setViewportSize({width: 1440, height: 900});
  const ids = await openList(page, rows, bankData);
  const list = transactionList(page);
  const dock = selectionDock(page);
  const box = (index: number) => rowParts(list.rows.nth(index)).select;
  const shown = (index: number) =>
    box(index).evaluate((element) => getComputedStyle(element).opacity);
  const tile = (index: number) => rowParts(list.rows.nth(index)).tile;

  return {writes, ids, list, dock, box, shown, tile};
}

test('a row’s checkbox shows on hover in place of its tile, and picking it shows every row’s and opens the dock with the row’s total', async ({
  page,
  bankData,
}) => {
  const {list, dock, box, shown, tile} = await pickingOnDesktop(page, bankData);
  await page.mouse.move(0, 0);
  expect(await shown(0)).toBe('0');
  await expect(tile(0)).toBeVisible();
  await list.rows.nth(0).hover();
  expect(await shown(0)).toBe('1');
  await expect(tile(0)).toBeHidden();
  expect(await isRound(box(0))).toBe(true);
  await expect(list.totals).toBeVisible();

  await box(0).click();
  await expect(box(0)).toBeChecked();
  await expect(dock.summary).toHaveText('1 selected · -€10.00');
  await expect(list.totals).toBeVisible();
  await page.mouse.move(0, 0);
  expect(await shown(0)).toBe('1');
  expect(await shown(1)).toBe('1');
  await expect(tile(1)).toBeHidden();
});

test('Shift picks a range of rows, and the dock totals only the picked rows that count toward totals', async ({
  page,
  bankData,
}) => {
  const {dock, box} = await pickingOnDesktop(page, bankData);
  await box(0).click();
  await box(3).click({modifiers: ['Shift']});
  for (const index of [0, 1, 2, 3]) await expect(box(index)).toBeChecked();
  await expect(dock.summary).toHaveText('4 selected · -€29.00');
  await box(5).click({modifiers: ['Shift']});
  await expect(dock.summary).toHaveText('6 selected');
  await box(5).click();
  await expect(dock.summary).toHaveText('5 selected · -€29.00');
  await box(4).click();
  await expect(dock.summary).toHaveText('4 selected · -€29.00');
});

test('the dock changes the picked rows’ category once a pop-up confirms it', async ({
  page,
  bankData,
}) => {
  const {writes, ids, list, dock, box} = await pickingOnDesktop(page, bankData);
  await box(0).click();
  await box(3).click({modifiers: ['Shift']});
  await dock.category.click();
  await page.getByRole('option', {name: 'Housing and utilities'}).click();
  const popup = page.getByRole('dialog', {name: 'Change category'});
  await expect(popup.getByRole('heading')).toHaveText('Change 4 to Housing and utilities?');
  await popup.getByRole('button', {name: 'Change 4'}).click();
  await expect(dock.root).toHaveCount(0);
  await expect(list.totals).toBeVisible();
  expect(writes).toEqual([
    {
      transactionIds: expect.arrayContaining(ids.slice(0, 4)) as unknown,
      category: 'HOUSING_AND_UTILITIES',
      scope: 'SELECTED',
      saveId: expect.any(String) as unknown,
    },
  ]);
  expect((writes[0] as {transactionIds: string[]}).transactionIds).toHaveLength(4);
  for (const index of [0, 2, 3])
    await expect(rowParts(list.rows.nth(index)).line).toHaveText('Housing and utilities');
});

test('the dock picks every shown row, then every matching row', async ({page, bankData}) => {
  const {list, dock, box} = await pickingOnDesktop(page, bankData);
  await list.rows.nth(1).hover();
  await box(1).click();
  await dock.root.getByRole('button', {name: 'Select 50 shown'}).click();
  await expect(dock.summary).toHaveText('50 selected');
  await expect(box(49)).toBeChecked();
  await list.loadRows(100);
  await dock.root.getByRole('button', {name: 'Select 100 shown'}).click();
  await expect(dock.summary).toHaveText('100 selected');
  await dock.root.getByRole('button', {name: 'Select all 120'}).click();
  await expect(dock.summary).toHaveText('All 120 selected');
  await expect(dock.root.getByRole('button', {name: /^Select /})).toHaveCount(0);
  await box(0).click();
  await expect(dock.summary).toHaveText(/^(99|119) selected/);
});

test('while rows are picked, a row focused at the bottom of the page stays above the dock', async ({
  page,
  bankData,
}) => {
  const {list, dock, box} = await pickingOnDesktop(page, bankData);
  await list.rows.nth(1).hover();
  await box(1).click();
  await expect(dock.root).toBeVisible();
  // Chromium: centres a row it has to scroll to.
  const reached = rowParts(list.rows.nth(49)).open;
  await pageScroller(page).evaluate(
    (scroller, bottom) => scroller.scrollBy(0, bottom),
    (await boxOf(reached)).y + (await boxOf(reached)).height - (await contentBox(page)).bottom,
  );
  const covered = await boxOf(reached);
  expect(covered.y + covered.height, 'the row starts under the dock').toBeGreaterThan(
    (await boxOf(dock.root)).y + 1,
  );
  await reached.focus();
  const [reachedBox, dockBox] = await Promise.all([boxOf(reached), boxOf(dock.root)]);
  expect(reachedBox.y + reachedBox.height).toBeLessThanOrEqual(dockBox.y + 1);
});

async function pickAllButOne(page: Page, bankData: BankData) {
  const parts = await pickingOnDesktop(page, bankData);
  const {list, dock, box} = parts;
  await list.rows.nth(1).hover();
  await box(1).click();
  await dock.root.getByRole('button', {name: 'Select 50 shown'}).click();
  await dock.root.getByRole('button', {name: 'Select all 120'}).click();
  await box(0).click();
  await expect(dock.summary).toHaveText('49 selected');
  return parts;
}

test('Escape closes the dock’s category picker with the rows still picked', async ({
  page,
  bankData,
}) => {
  const {dock} = await pickAllButOne(page, bankData);
  await dock.category.click();
  const picker = page
    .getByRole('dialog')
    .filter({has: page.getByRole('listbox', {name: 'Suggestions'})});
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(dock.summary).toHaveText('49 selected');
});

test('Escape in the search keeps the rows picked', async ({page, bankData}) => {
  const {list, dock} = await pickAllButOne(page, bankData);
  await list.search.focus();
  await page.keyboard.press('Escape');
  await expect(dock.summary).toHaveText('49 selected');
});

test('Escape on a row drops every picked row', async ({page, bankData}) => {
  const {list, dock, box} = await pickAllButOne(page, bankData);
  await box(0).focus();
  await page.keyboard.press('Escape');
  await expect(dock.root).toHaveCount(0);
  await expect(list.totals).toBeVisible();
  await expect(page.getByRole('checkbox', {checked: true})).toHaveCount(0);
});

async function pickingOnPhone(page: Page, bankData: BankData) {
  await page.clock.install({time: TODAY});
  await openList(page, history(), bankData);
  const list = transactionList(page);
  const dock = selectionDock(page);
  const details = transactionDetails(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = async (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    at?: {x: number; y: number},
  ) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: at ? [at] : []});
  const middleOf = async (target: Locator) => {
    const row = await boxOf(target);
    return {x: Math.round(row.x + row.width / 2), y: Math.round(row.y + row.height / 2)};
  };
  const rowButton = (index: number) => rowParts(list.rows.nth(index)).open;
  const tapRow = async (index: number) => {
    const {x, y} = await middleOf(rowButton(index));
    await page.touchscreen.tap(x, y);
  };
  const box = (index: number) => rowParts(list.rows.nth(index)).select;

  const startPicking = async () => {
    await touch('touchStart', await middleOf(rowParts(list.rows.nth(1)).tile));
    await page.clock.runFor(600);
    await touch('touchEnd');
  };
  return {list, dock, details, touch, middleOf, rowButton, tapRow, box, startPicking};
}

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('a held row that the finger moves up or sideways is not picked', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const {dock, touch, middleOf, rowButton} = await pickingOnPhone(page, bankData);
    const first = await middleOf(rowButton(0));
    await touch('touchStart', first);
    await touch('touchMove', {x: first.x, y: first.y - 40});
    await page.clock.runFor(600);
    await touch('touchEnd');
    await expect(dock.summary).toHaveCount(0);
    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
    await touch('touchStart', first);
    await touch('touchMove', {x: first.x - 40, y: first.y});
    await page.clock.runFor(600);
    await touch('touchEnd');
    await expect(dock.summary).toHaveCount(0);
  });

  test('holding a row starts picking: the selection line takes the search line’s place over a dock, and the tiles turn into checkboxes', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const {list, dock, details, touch, middleOf, box} = await pickingOnPhone(page, bankData);
    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
    await touch('touchStart', await middleOf(rowParts(list.rows.nth(1)).tile));
    await page.clock.runFor(600);
    await expect(box(1)).toBeChecked();
    await touch('touchEnd');
    await expect(dock.summary).toHaveText('1 selected · -€10.00');
    await expect(list.search).toBeHidden();
    await expect(dock.root).toBeVisible();
    await expect(details.root).toHaveCount(0);
    await expect(box(1)).toBeChecked();
    await expect(rowParts(list.rows.nth(4)).tile).toBeHidden();
  });

  test('while picking, a tap picks or drops a row', async ({page, bankData, browserName}) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const {dock, tapRow, box, startPicking} = await pickingOnPhone(page, bankData);
    await startPicking();
    await tapRow(2);
    await expect(dock.summary).toHaveText('2 selected · -€20.00');
    await tapRow(1);
    await expect(box(1)).not.toBeChecked();
    await expect(dock.summary).toHaveText('1 selected · -€10.00');
  });

  test('while picking, holding a row picks it, and a tap drops it again', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const {dock, touch, middleOf, rowButton, tapRow, box, startPicking} = await pickingOnPhone(
      page,
      bankData,
    );
    await startPicking();
    await touch('touchStart', await middleOf(rowButton(3)));
    await page.clock.runFor(600);
    await expect(box(3)).toBeChecked();
    await touch('touchEnd');
    await expect(dock.summary).toHaveText('2 selected · -€20.00');
    await tapRow(3);
    await expect(dock.summary).toHaveText('1 selected · -€10.00');
  });

  test('while picking, Select all picks the shown rows, then All 120 every row', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const {dock, startPicking} = await pickingOnPhone(page, bankData);
    await startPicking();
    await page.getByRole('button', {name: 'Select all', exact: true}).tap();
    await expect(dock.summary).toHaveText('50 selected · -€465.00');
    await page.getByRole('button', {name: 'All 120', exact: true}).tap();
    await expect(dock.summary).toHaveText('All 120 selected');
  });

  test('Done drops every matching row and ends picking, and a tap then opens a row', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const {list, dock, details, tapRow, startPicking} = await pickingOnPhone(page, bankData);
    await startPicking();
    await page.getByRole('button', {name: 'Select all', exact: true}).tap();
    await page.getByRole('button', {name: 'All 120', exact: true}).tap();
    await expect(dock.summary).toHaveText('All 120 selected');
    await dock.done.click();
    await expect(dock.root).toHaveCount(0);
    await expect(list.search).toBeVisible();
    await expect(page.getByRole('checkbox', {checked: true})).toHaveCount(0);
    await tapRow(2);
    await expect(details.root).toBeVisible();
    await details.close.tap();
    await expect(details.root).toHaveCount(0);
    await expect(rowParts(list.rows.nth(3)).select).toHaveCount(0);
  });

  test('Select shows a checkbox on every row, and dropping the last picked row keeps picking until Done', async ({
    page,
    bankData,
  }) => {
    await openList(page, history(), bankData);
    const list = transactionList(page);
    const dock = selectionDock(page);
    const box = (index: number) => rowParts(list.rows.nth(index)).select;
    await startSelecting(page);
    await expect(dock.summary).toHaveText('Select transactions');
    await expect(dock.root).toHaveCount(0);
    await box(3).tap();
    await expect(box(3)).toBeChecked();
    await expect(dock.summary).toHaveText('1 selected · -€10.00');
    await expect(dock.root).toBeVisible();
    await box(3).tap();
    await expect(dock.root).toHaveCount(0);
    await expect(dock.summary).toHaveText('Select transactions');
    await dock.done.click();
    await expect(dock.summary).toHaveCount(0);
    await expect(list.search).toBeVisible();
  });

  test('a sheet keeps its search box in view while the on-screen keyboard opens over it and changes height', async ({
    page,
    bankData,
  }) => {
    await openList(page, history(), bankData);
    // Playwright: no test browser shows an on-screen keyboard.
    const keyboard = (height: number) =>
      page.evaluate((shown) => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, 'height', {
          configurable: true,
          get: () => window.innerHeight - shown,
        });
        viewport.dispatchEvent(new Event('resize'));
      }, height);
    const inView = (field: Locator) =>
      field.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.visualViewport!.height;
      });
    const dock = selectionDock(page);
    const sheets = [
      {
        open: () => filterPanel(page).open('Category'),
        search: page.getByRole('combobox', {name: 'Find category'}),
        top: 12,
        layers: 2,
      },
      {
        open: async () => {
          await startSelecting(page);
          await rowParts(transactionList(page).rows.nth(0)).select.tap();
          await dock.tag.tap();
        },
        search: bulkTagSheet(page).getByRole('combobox'),
        top: 16,
        layers: 1,
      },
      {
        open: () => dock.category.tap(),
        search: page.getByRole('searchbox', {name: 'Search categories'}),
        top: 16,
        layers: 1,
      },
    ];
    for (const [index, {open, search, top, layers}] of sheets.entries()) {
      await open();
      const sheet = page.getByRole('dialog');
      await sheet.evaluate((element) => {
        for (const animation of element.getAnimations()) {
          animation.pause();
          animation.currentTime = Number(animation.effect!.getComputedTiming().duration) / 4;
        }
      });
      await search.focus();
      await keyboard(320);
      await sheet.evaluate((element) => {
        for (const animation of element.getAnimations()) animation.finish();
      });
      await animationsSettled(sheet);
      await expect.poll(() => inView(search), `sheet ${index} over the keyboard`).toBe(true);
      expect((await boxOf(sheet)).y, `sheet ${index} over the keyboard`).toBe(top);
      await keyboard(250);
      await expect.poll(() => inView(search), `sheet ${index} over a shorter keyboard`).toBe(true);
      await search.blur();
      await keyboard(0);
      await expect
        .poll(async () => {
          const {y, height} = await boxOf(sheet);
          return y + height;
        }, `sheet ${index} with the keyboard closed`)
        .toBe(page.viewportSize()!.height);
      // Safari: a browser bar or a rounded pixel also shortens the visual viewport.
      const limit = () => sheet.evaluate((element) => getComputedStyle(element).maxHeight);
      const ownLimit = await limit();
      await keyboard(40);
      expect(await limit(), `sheet ${index} with no keyboard`).toBe(ownLimit);
      await keyboard(0);
      for (let layer = 0; layer < layers; layer++) await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('turning the phone keeps the tag being typed for selected rows', async ({
    page,
    bankData,
  }) => {
    await openList(page, history(), bankData);
    await startSelecting(page);
    await rowParts(transactionList(page).rows.nth(0)).select.tap();
    const dock = page.getByRole('toolbar', {name: 'Selected transactions', includeHidden: true});
    await dock.getByRole('button', {name: 'Tag', exact: true}).click();
    const tag = bulkTagSheet(page).getByRole('combobox');
    await tag.fill('Rome trip');
    await page.setViewportSize({width: 667, height: 375});
    await expect
      .poll(() => dock.evaluate((element) => !!element.closest('[data-page-scroller]')))
      .toBe(true);
    await expect(tag).toBeVisible();
    await expect(tag).toHaveValue('Rome trip');
  });
});
