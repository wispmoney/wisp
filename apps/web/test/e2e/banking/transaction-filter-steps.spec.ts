import type {Locator} from '@playwright/test';
import type {BankLogo, TestBankTransactionInput} from '@wisp/contracts';

import {history, shopRow} from '../../data/test-bank-data.data';
import {API_URL, expect, filterPanel, sortMenu, test, transactionList} from '../../fixtures';
import {errorReply, holdRequests, mockApi} from '../../utils/api-mocks';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {openHistory, openLayer} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam'});

const paying = (description: string, amount: string): TestBankTransactionInput =>
  shopRow(0, '2026-11-01', {description, amount});

const MERCHANTS = /\/merchants(\?|$)/;

const watchHeights = (layer: Locator) =>
  layer.evaluateHandle((element) => {
    const heights = new Set<number>();
    const look = () => {
      heights.add(Math.round(element.getBoundingClientRect().height));
      requestAnimationFrame(look);
    };
    look();
    return heights;
  });

for (const [screen, viewport] of Object.entries({
  phone: {width: 390, height: 844},
  desktop: {width: 1440, height: 900},
}))
  test(`on a ${screen}, Merchant asks for its list as Filters opens, and keeps one height through grey rows, a failure, being offline and the answer`, async ({
    page,
    context,
    bankData,
  }) => {
    test.slow();
    await bankData({
      accounts: [
        {
          transactions: [
            paying('Example Bakery', '-500.00'),
            paying('Example Bookshop', '-400.00'),
          ],
        },
      ],
    });
    let failing = true;
    await errorReply(page, MERCHANTS, {status: 404, when: () => failing});
    const release = await holdRequests(page, MERCHANTS);
    await openHistory(page, viewport);
    const layer = await openLayer(page);
    await expect.poll(() => release.held.length).toBe(1);
    const {root} = layer;
    let heights;
    try {
      await layer.facet('Merchant').click();
      const loading = root.getByRole('status').filter({hasText: 'Loading merchants…'});
      await expect(loading).toBeVisible();
      await animationsSettled(root);
      heights = await watchHeights(root);
    } finally {
      release();
    }
    await expect(root.getByRole('alert')).toHaveText("Couldn't load merchants.");
    await context.setOffline(true);
    const search = root.getByRole('combobox', {name: 'Find merchant'});
    await search.fill('bakery');
    await expect(root.getByRole('alert')).toHaveText("Couldn't load merchants. You're offline.");
    failing = false;
    await context.setOffline(false);
    await expect(root.getByRole('option')).toHaveText(['Example Bakery']);
    await search.fill('');
    await expect(root.getByRole('option')).toHaveText(['Example Bakery', 'Example Bookshop']);
    await search.fill('nothing');
    await expect(root.getByText('No matching merchant')).toBeVisible();
    expect(await heights.evaluate((seen) => [...seen])).toHaveLength(1);
  });

test.describe('with the bank logos mocked', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  for (const more of [0, 8])
    test(`with ${2 + more} accounts, each has its bank’s logo, or its initials without one, and a logo that arrives or fails moves nothing`, async ({
      page,
      bankData,
    }) => {
      const logo = 'https://enablebanking.com/brands/NL/Example-Bank/';
      await mockApi<BankLogo>(page, `${API_URL}/bank-connections/aspsps/logos/**`, {url: logo});
      let failing = false;
      const release = await holdRequests(page, logo, {
        then: (route) =>
          failing
            ? route.abort()
            : route.fulfill({
                contentType: 'image/svg+xml',
                body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40"/></svg>',
              }),
      });
      await bankData({
        bankName: 'Example Bank',
        accounts: [
          {name: 'Example Current', transactions: history()},
          ...Array.from({length: more}, (_, index) => ({name: `Example ${index + 1}`})),
        ],
      });
      await bankData({
        statementFiles: true,
        accounts: [{name: 'Example Card', bankName: 'Sample Savings'}],
      });
      await openHistory(page);
      const panel = await filterPanel(page).open('Account');
      const markOf = (name: string) =>
        panel
          .locator('[aria-pressed], [role="option"]')
          .filter({hasText: name})
          .getByTestId('account-bank-logo');
      const marks = [markOf('Example Current'), markOf('Example Card')];
      await expect(marks[1]).toHaveText('SS');
      await animationsSettled(panel);
      const image = marks[0].locator('img');
      const places = () => Promise.all([...marks, panel].map(boxOf));
      let before;
      try {
        await expect.poll(() => release.held.length).toBeGreaterThan(0);
        before = await places();
      } finally {
        release();
      }
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBeGreaterThan(0);
      expect(layoutShifts(before, await places())).toEqual([]);

      failing = true;
      await page.reload();
      await filterPanel(page).open('Account');
      await expect(marks[0]).toHaveText('EB');
      await animationsSettled(panel);
      expect(layoutShifts(before, await places())).toEqual([]);
    });
});

for (const width of [1440, 390, 320])
  test(`at ${width}px Exact asks for one amount, in the place and size At least had, and says nothing about limits`, async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width, height: 844});
    const layer = await openLayer(page);
    await layer.open('Amount');
    await animationsSettled(layer.root);
    const {root} = layer;
    const limits = root.getByText('Both limits are included.');
    const atLeast = root.getByRole('textbox', {name: 'At least'});
    await expect(limits).toBeVisible();
    const before = await Promise.all([atLeast, root].map(boxOf));
    await root.getByRole('tab', {name: 'Exact'}).click();
    await expect(root.getByRole('textbox')).toHaveCount(1);
    await expect(limits).toBeHidden();
    const exact = root.getByRole('textbox', {name: 'Amount'});
    expect(layoutShifts(before, await Promise.all([exact, root].map(boxOf)))).toEqual([]);
    await exact.fill('10');
    await layer.close();
    await expect(transactionList(page).chips).toHaveText(['€10']);
  });

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('Sort by is a step of the three-dots menu: Back and Escape return to its row, and an order closes the sheet', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width: 390, height: 844});
    const sort = sortMenu(page);
    const back = sort.root.getByRole('button', {name: 'Back', exact: true});
    await sort.more.focus();
    await page.keyboard.press('Enter');
    await sort.item.press('Enter');
    await expect(sort.heading).toBeFocused();
    await back.press('Enter');
    await expect(sort.item).toBeFocused();
    await sort.item.press('Enter');
    await expect(sort.heading).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sort.item).toBeFocused();
    await sort.item.tap();
    await expect(sort.picked).toHaveText('Newest first');
    await back.tap();
    await sort.item.tap();
    await sort.order('Oldest first').tap();
    await expect(sort.root).toBeHidden();
    await expect(sort.more).toBeFocused();
    await expect(transactionList(page).chips).toHaveText(['Oldest first']);
    await sort.more.tap();
    await expect(sort.item).toHaveAccessibleName('Sort by Oldest first');
  });
});
