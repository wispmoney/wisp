import type {Locator, Page} from '@playwright/test';

import {HOME_NOW, standingOutHome} from '../../data/home-bank-data.data';
import {
  accountsPage,
  bulkEditing,
  expect,
  home,
  merchantPanel,
  openQuickSearch,
  sortMenu,
  test,
} from '../../fixtures';
import {transactionDetails} from '../../parts/transaction-details';
import {boxOf, expectLoaded, layoutShifts, swipeDrawerDown} from '../../utils/layout';
import {allRecurring, detail, row as seriesRow} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam'});

const latestGym = (page: Page) =>
  home(page)
    .latest.getByRole('link', {name: /Example Gym/})
    .first();

async function startSecondPressAtStepBack(back: Locator) {
  await back.evaluate((button) => {
    const {x, y, width, height} = button.getBoundingClientRect();
    const place = {clientX: x + width / 2, clientY: y + height / 2, bubbles: true};
    const press = () =>
      button.dispatchEvent(new PointerEvent('pointerdown', {...place, pointerType: 'mouse'}));
    window.addEventListener('popstate', press, {once: true, capture: true});
  });
  return () => back.dispatchEvent('click', {detail: 2});
}

async function openHome(page: Page) {
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  await expectLoaded(page.getByRole('main'));
}

for (const {device, viewport, over, title} of [
  {device: 'phone', viewport: {width: 390, height: 700}, over: '/', title: 'Wisp'},
  {
    device: 'desktop',
    viewport: {width: 1440, height: 700},
    over: '/transactions',
    title: 'Transactions · Wisp',
  },
])
  test(`on a ${device}, details opened from Home go on to others and Back, survive a reload, and close back to the row on Home`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize(viewport);
    await bankData(standingOutHome());
    await openHome(page);
    const row = latestGym(page);
    await row.focus();
    const before = await boxOf(row);
    await row.press('Enter');

    const details = transactionDetails(page);
    const isOver = () => expect.poll(() => new URL(page.url()).pathname).toBe(over);
    await expect(details.facts).toContainText('3 Nov');
    await expect(details.back).toHaveCount(0);
    await isOver();
    await expect(page).toHaveTitle(title);

    const next = details.aroundRows.filter({hasText: '27 Oct'});
    await next.click();
    await expect(details.facts).toContainText('27 Oct');
    await isOver();
    await details.back.click();
    await expect(details.facts).toContainText('3 Nov');
    await expect(next).toBeFocused();
    await expect(details.back).toHaveCount(0);

    await page.goForward();
    await expect(details.facts).toContainText('27 Oct');
    await details.close.click();
    await expect(page).toHaveURL('/');
    await expect(details.root).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect.poll(async () => layoutShifts(before, await boxOf(row))).toEqual([]);

    await row.press('Enter');
    await next.click();
    await expect(details.facts).toContainText('27 Oct');
    await page.reload();
    await expect(details.facts).toContainText('27 Oct');
    await expect(details.back).toBeVisible();
    await isOver();
    await details.close.click();
    await expect(page).toHaveURL('/');
    await expect(details.root).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
  });

for (const width of [390, 1440])
  test(`at ${width} px, a merchant opened from a payment on Home goes on to another payment, one step at a time also by double presses, and returns to the first by the row that names it`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 700});
    await bankData(standingOutHome());
    await openHome(page);
    const row = latestGym(page);
    await row.dblclick();
    const payment = transactionDetails(page);
    const merchant = merchantPanel(page);
    await expect(payment.facts).toContainText('3 Nov');
    await payment.merchant.click();
    await expect(merchant.kind).toBeFocused();
    await expect(page).toHaveTitle(width === 390 ? 'Wisp' : 'Transactions · Wisp');
    await merchant.interval('Year').click();
    const other = merchant.rows.filter({hasText: '20 Oct'});
    await other.click();
    await expect(payment.facts).toContainText('20 Oct');
    const endSecondPress = await startSecondPressAtStepBack(payment.back);
    await payment.back.click();
    await expect(merchant.interval('Year')).toBeVisible();
    await endSecondPress();
    await expect(other).toBeFocused();
    await expect(merchant.interval('Year')).toHaveAttribute('aria-selected', 'true');

    await merchant.rows.filter({hasText: 'This one'}).click();
    await expect(payment.facts).toContainText('3 Nov');
    await expect(payment.back).toHaveCount(0);
    await expect(payment.merchant).toBeFocused();
    await payment.merchant.click();
    await expect(merchant.kind).toBeVisible();
    await merchant.close.click();
    await expect(page).toHaveURL('/');
    await expect(merchant.root).toHaveCount(0);
    await expect(row).toBeFocused();
  });

for (const {width, over} of [
  {width: 390, over: '/'},
  {width: 1440, over: '/upcoming'},
])
  test(`at ${width} px, a recurring payment opened from Home goes on to a payment and its merchant, survives a reload, and closes back to its row on Home`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 700});
    await bankData(standingOutHome());
    await openHome(page);
    const row = home(page)
      .section('Upcoming')
      .getByRole('link', {name: /^Example Mobile/});
    await row.focus();
    const before = await boxOf(row);
    await row.press('Enter');
    const series = detail(page);
    const payment = transactionDetails(page);
    const listed = series.getByRole('list', {name: 'Payments to Example Mobile'});
    const first = listed.getByRole('link').first();
    await expect(first).toBeVisible();
    await expect(series.getByRole('button', {name: 'Back', exact: true})).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(over);

    await first.click();
    await expect(payment.step).toHaveText('Transaction');
    await payment.merchant.click();
    await expect(merchantPanel(page).kind).toBeVisible();
    await page.goBack();
    await expect(payment.merchant).toBeFocused();
    await page.reload();
    await expect(payment.merchant).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(over);
    await payment.series.click();
    await expect(first).toBeVisible();
    await expect(series.getByRole('button', {name: 'Back', exact: true})).toHaveCount(0);

    await series.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(page).toHaveURL('/');
    await expect(series).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
    expect((await boxOf(row)).height).toBe(before.height);
  });

for (const width of [390, 1440])
  test(`at ${width} px, a recurring payment opened from all recurring goes back to the list on its row, and Close leaves both`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 700});
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/upcoming');
    await expectLoaded(page.getByRole('main'));
    const opener = page.getByRole('button', {name: 'All recurring', exact: true});
    await opener.click();
    const row = seriesRow(allRecurring(page), 'Example Mobile').getByRole('button').first();
    await row.click();
    await expect(detail(page)).toContainText('Example Mobile');
    await detail(page).getByRole('button', {name: 'Back', exact: true}).click();
    await expect(row).toBeFocused();
    await row.click();
    await detail(page).getByRole('button', {name: 'Close', exact: true}).click();
    await expect(detail(page)).toHaveCount(0);
    await expect(allRecurring(page)).toHaveCount(0);
    await expect(page).toHaveURL('/upcoming');
    await expect(opener).toBeFocused();
  });

for (const {width, over} of [
  {width: 390, over: '/trends'},
  {width: 1440, over: '/accounts'},
])
  test(`at ${width} px, an account opened from the balance in Trends goes on to a transaction and Back, and closes back to its row`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 700});
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/trends?view=balance');
    await expectLoaded(page.getByRole('main'));
    const row = page.getByRole('region', {name: 'By account'}).getByRole('link').first();
    await row.focus();
    const before = await boxOf(row);
    await row.press('Enter');
    const {panel, closePanel, edit} = accountsPage(page);
    const recent = panel.getByRole('region', {name: 'Transactions'}).getByRole('listitem');
    const second = recent.nth(1).getByRole('link');
    await expect(second).toBeVisible();
    await expect(panel.getByRole('button', {name: 'Back', exact: true})).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(over);

    await second.click();
    const payment = transactionDetails(page);
    await expect(payment.step).toHaveText('Transaction');
    expect(new URL(page.url()).pathname).toBe(over);
    await payment.back.click();
    await expect(second).toBeFocused();
    await edit('Name').click();
    await panel.getByRole('button', {name: 'Back', exact: true}).click();
    await expect(edit('Name')).toBeFocused();

    await closePanel.click();
    await expect(page).toHaveURL('/trends?view=balance');
    await expect(panel).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect.poll(async () => layoutShifts(before, await boxOf(row))).toEqual([]);
  });

test('details opened from Home on a phone keep an unsaved note when the window widens onto their own page, and close back to Home', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 700});
  await bankData(standingOutHome());
  await openHome(page);
  const row = latestGym(page);
  await row.click();
  const details = transactionDetails(page);
  await details.note.click();
  await details.noteText.fill('Paid for two');
  await expect(page).toHaveURL(/\/\?/);

  await page.setViewportSize({width: 1440, height: 700});
  await expect(page).toHaveURL(/\/transactions\?.*transactionId=/);
  await expect(details.noteText).toHaveValue('Paid for two');
  await page.setViewportSize({width: 390, height: 700});
  await expect(details.noteText).toHaveValue('Paid for two');
  await details.back.click();
  await details.close.click();
  await expect(page).toHaveURL('/');
  await expect(row).toBeFocused();
});

for (const width of [390, 1440])
  test(`at ${width} px, an address copied from open details shows them on their own page, and closing them stays there`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 700});
    await bankData(standingOutHome());
    await openHome(page);
    await latestGym(page).click();
    const details = transactionDetails(page);
    await expect(details.facts).toContainText('3 Nov');
    const copied = page.url();

    const other = await page.context().newPage();
    await other.setViewportSize({width, height: 700});
    await other.clock.setFixedTime(HOME_NOW);
    await other.goto(copied);
    const opened = transactionDetails(other);
    await expect(opened.facts).toContainText('3 Nov');
    await expect(other).toHaveURL(/\/transactions\?transactionId=[\w-]+$/);
    await expect(other).toHaveTitle('Transactions · Wisp');
    await expect(opened.back).toHaveCount(0);
    await opened.close.click();
    await expect(opened.root).toHaveCount(0);
    await expect(other).toHaveURL('/transactions');
  });

test('on a phone, details opened by a double press on Home close with one press', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 700});
  await bankData(standingOutHome());
  await openHome(page);
  await latestGym(page).dblclick();
  const details = transactionDetails(page);
  await expect(details.facts).toContainText('3 Nov');
  await details.close.click();
  await expect(details.root).toHaveCount(0);
  await expect(page).toHaveURL('/');
});

test('on a phone, dragging down details opened from other details closes them all', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', "needs Chromium's touch input");
  await page.setViewportSize({width: 390, height: 700});
  await bankData(standingOutHome());
  await openHome(page);
  const row = latestGym(page);
  await row.click();
  const details = transactionDetails(page);
  await details.merchant.click();
  const merchant = merchantPanel(page);
  await expect(merchant.back).toBeVisible();
  await swipeDrawerDown(page, merchant.root);
  await expect(page).toHaveURL('/');
  await expect(row).toBeFocused();
});

test.describe('in a wide window', () => {
  test.use({viewport: {width: 1440, height: 900}});

  for (const start of ['/', '/trends?view=balance'])
    test(`a merchant found by quick search on ${start} closes back to it`, async ({
      page,
      bankData,
    }) => {
      await bankData(standingOutHome());
      await page.clock.setFixedTime(HOME_NOW);
      await page.goto(start);
      await expectLoaded(page.getByRole('main'));
      const {layer, merchants} = await openQuickSearch(page);
      await page.keyboard.type('gym');
      await merchants.getByRole('link', {name: /^Example Gym/}).click();
      await expect(layer).toHaveCount(0);
      const merchant = merchantPanel(page);
      await expect(merchant.root).toBeVisible();
      await expect(page).toHaveURL(/\/trends\?merchant=[\w-]+$/);
      await merchant.close.click();
      await expect(merchant.root).toHaveCount(0);
      await expect(page).toHaveURL(start);
    });

  test('a merchant found by quick search beside a list shown further closes back to all its rows', async ({
    page,
    bankData,
  }) => {
    const data = standingOutHome();
    data.accounts[0].transactions!.push(
      ...Array.from({length: 55}, (_, index) => ({
        amount: '-3.00',
        bookingDate: '2026-11-03',
        counterpartyName: `Example Stall ${index}`,
        category: 'GROCERIES' as const,
        categorySource: 'AI' as const,
      })),
    );
    await bankData(data);
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/trends?by=merchant');
    const rows = page.locator('[data-opener-part=breakdown]').getByRole('listitem');
    await expect(rows).toHaveCount(50);
    await rows.first().hover();
    await page.mouse.wheel(0, 5000);
    await expect.poll(() => rows.count()).toBeGreaterThan(55);
    const all = await rows.count();
    await page.mouse.wheel(0, -9000);
    await expect(rows.first()).toBeInViewport();
    const before = await boxOf(rows.first());
    const {layer, merchants} = await openQuickSearch(page);
    await page.keyboard.type('gym');
    await merchants.getByRole('link', {name: /^Example Gym/}).click();
    await expect(layer).toHaveCount(0);
    const merchant = merchantPanel(page);
    await expect(merchant.root).toBeVisible();
    await merchant.close.click();
    await expect(merchant.root).toHaveCount(0);
    await expect(rows).toHaveCount(all);
    await expect.poll(async () => layoutShifts(before, await boxOf(rows.first()))).toEqual([]);
  });

  test('Balance in Trends closes a merchant and the transaction opened from it', async ({
    page,
    bankData,
  }) => {
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/trends?by=merchant');
    await page
      .getByRole('main')
      .getByRole('link', {name: /Example Gym/})
      .click();
    const merchant = merchantPanel(page);
    await merchant.rows.first().click();
    const transaction = page.getByRole('complementary', {name: 'Transaction', exact: true});
    await expect(transaction).toBeVisible();
    await page.getByRole('tab', {name: 'Balance'}).click();
    await expect(transaction).toHaveCount(0);
    await expect(merchant.root).toHaveCount(0);
    await expect(page).toHaveURL(/\/trends\?.*view=balance/);
    await expect(page).not.toHaveURL(/open=|merchant=/);
  });

  test('a transaction found by quick search opens over the filtered list, and closing it keeps the filter', async ({
    page,
    bankData,
  }) => {
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/transactions?cashFlows=%5B%22INCOME%22%5D');
    await expectLoaded(page.getByRole('main'));
    const filtered = page.url();
    const {layer, transactions} = await openQuickSearch(page);
    await page.keyboard.type('gym');
    await transactions
      .getByRole('link', {name: /Example Gym/})
      .first()
      .click();
    await expect(layer).toHaveCount(0);
    const details = transactionDetails(page);
    await expect(details.root).toBeVisible();
    await expect(page).toHaveURL(/cashFlows=.+transactionId=/);
    await details.close.click();
    await expect(details.root).toHaveCount(0);
    await expect(page).toHaveURL(filtered);
  });

  test('sorting the list beside details opened from Home keeps their steps, and closing them stays on the list', async ({
    page,
    bankData,
  }) => {
    await bankData(standingOutHome());
    await openHome(page);
    await latestGym(page).click();
    const details = transactionDetails(page);
    await details.merchant.click();
    const merchant = merchantPanel(page);
    await expect(merchant.back).toBeVisible();

    const sort = sortMenu(page);
    await sort.open();
    await sort.order('Largest in first').click();
    await expect(sort.root).toHaveCount(0);
    await expect(page).toHaveURL(/sort=/);
    await merchant.back.click();
    await expect(details.facts).toContainText('3 Nov');
    await expect(details.back).toHaveCount(0);
    await expect(page).toHaveURL(/sort=/);

    await details.merchant.click();
    await expect(merchant.back).toBeVisible();
    await merchant.close.click();
    await expect(merchant.root).toHaveCount(0);
    await expect(page).toHaveURL(/\/transactions\?.*sort=/);
    await expect(page).not.toHaveURL(/transactionId|open=/);
  });

  for (const {what, use, left} of [
    {
      what: 'range of the balance',
      use: (page: Page) => {
        const {balanceRange, total} = accountsPage(page);
        return balanceRange(total).getByRole('tab', {name: '3 months'}).click();
      },
      left: /\/accounts\?range=[^&]+$/,
    },
    {
      what: 'day on the balance line',
      use: async (page: Page) => {
        const {balanceLine, total} = accountsPage(page);
        await balanceLine(total).press('ArrowLeft');
        await page.keyboard.press('Tab');
      },
      left: /\/accounts\?day=[^&]+$/,
    },
  ])
    test(`choosing another ${what} beside an account opened from Trends makes Close stay on Accounts`, async ({
      page,
      bankData,
    }) => {
      await bankData(standingOutHome());
      await page.clock.setFixedTime(HOME_NOW);
      await page.goto('/trends?view=balance');
      await page.getByRole('region', {name: 'By account'}).getByRole('link').first().click();
      const {panel, closePanel} = accountsPage(page);
      await expect(panel).toBeVisible();
      await use(page);
      await expect(page).toHaveURL(/(range|day)=/);
      await closePanel.click();
      await expect(panel).toHaveCount(0);
      await expect(page).toHaveURL(left);
    });

  test('Select transactions beside details opened from Home closes them and selects on the list', async ({
    page,
    bankData,
  }) => {
    await bankData(standingOutHome());
    await openHome(page);
    await latestGym(page).click();
    const details = transactionDetails(page);
    await expect(details.root).toBeVisible();
    const bulk = bulkEditing(page);
    await bulk.start();
    await expect(details.root).toHaveCount(0);
    await expect(page).toHaveURL(/\/transactions/);
    await expect(page).not.toHaveURL(/transactionId/);
    await expect(bulk.cancel).toBeFocused();
  });
});
