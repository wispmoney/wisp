import type {Locator, Page, Request} from '@playwright/test';
import type {
  BankTransactionsResponse,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';

import {
  API_URL,
  categorizeWalk,
  expect,
  rowParts,
  test,
  transactionDetails,
  transactionRow,
} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {filterChip} from '../../utils/transaction-filters';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const RAMP =
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAA9ElEQVR42u3dUQ0AIAxDwWlCE5rQhKshoh9LyD0JPQGt1mhlAgAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAADQEMDNOlk7a2VVEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAODQuT1qCwAAAAIAQAAACAAAAQAgAAAEAIAAABAAAAIAQAB+7QFOSZz9C1DlZwAAAABJRU5ErkJggg==';
const LIGHTER_RAMP =
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAA9UlEQVR42u3dQQ0AIBADwXujCU1oQhOGQEQfl5BZCR0BravWygQAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAoCaAk7WzVtbMGkEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAQ+frUVsAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAAC8GsPijBsOXKKZtsAAAAASUVORK5CYII=';
const BLANK =
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAwklEQVR42u3RMQEAAAzCMPybBhnbkUpoUp0WCwAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAD40lOlLMgbApgMAAAAASUVORK5CYII=';
const SAVINGS_IBAN = 'NL91ABNA0417164300';

const grocery = (
  bookingDate: string,
  description: string,
  extra: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput => ({
  amount: '-24.50',
  bookingDate,
  description,
  category: 'GROCERIES',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
  ...extra,
});
const market = (bookingDate: string) =>
  grocery(bookingDate, 'Example Market', {merchant: {brand: 'Example Market', logo: RAMP}});

async function addPayments(bankData: BankData) {
  await bankData({
    bankName: 'Example Bank',
    bankCountry: 'NL',
    accounts: [
      {
        name: 'Example Owner',
        transactionsFetchedThrough: '2026-09-30',
        transactions: [
          ...['2026-06-11', '2026-07-11', '2026-08-11', '2026-09-11'].map(market),
          ...['2026-06-05', '2026-07-05', '2026-08-05', '2026-09-05'].map((bookingDate) => ({
            amount: '-9.99',
            bookingDate,
            description: 'Example Stream',
            category: 'ENTERTAINMENT' as const,
            categoryStatus: 'COMPLETED' as const,
            categorySource: 'AI' as const,
            merchant: {brand: 'Example Stream', logo: RAMP},
          })),
          grocery('2026-09-12', 'Example Bakery'),
          grocery('2026-09-13', 'Example Cafe', {
            merchant: {brand: 'Example Cafe', logo: BLANK},
          }),
          {
            amount: '-24.50',
            bookingDate: '2026-09-14',
            description: 'Example Savings',
            counterpartyIban: SAVINGS_IBAN,
            merchant: {brand: 'Example Savings', logo: RAMP},
          },
        ],
      },
      {
        name: 'Example Owner',
        iban: SAVINGS_IBAN,
        transactions: [
          {amount: '24.50', bookingDate: '2026-09-14', description: 'Example Savings top-up'},
        ],
      },
    ],
  });
}

async function logoUrl(page: Page, description: string) {
  const response = await page.request.get(`${API_URL}/bank-transactions?limit=100`);
  const {transactions} = (await response.json()) as BankTransactionsResponse;
  return transactions.find((row) => row.displayDescription === description)!.merchantLogoUrl!;
}

const refuseLogo = (page: Page, src: string) => errorReply(page, `${API_URL}${src}`, {status: 404});

async function expectLogo(tile: Locator, src: string) {
  const image = tile.locator('img');
  await expect(image).toHaveAttribute('src', `${API_URL}${src}`);
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(128);
  // Browsers: an ordinary image request sends the cross-origin API session; an anonymous CORS one does not.
  expect(await image.evaluate((el: HTMLImageElement) => el.crossOrigin)).toBeNull();
  await expect(tile).toHaveCSS('background-color', await themeColour(tile.page(), 'logo-plate'));
  const ring = await tile.evaluate((el) => {
    const {borderTopWidth, borderTopStyle, borderTopLeftRadius} = getComputedStyle(el, '::after');
    return {borderTopWidth, borderTopStyle, isRound: parseFloat(borderTopLeftRadius) > 20};
  });
  expect(ring).toEqual({borderTopWidth: '1px', borderTopStyle: 'solid', isRound: true});
}

async function expectIcon(tile: Locator) {
  await expect(tile.locator('svg')).toHaveCount(1);
  await expect(tile.locator('img')).toHaveCount(0);
}

type MarkColours = {color: string; backgroundColor: string};

async function expectMark(mark: Locator, colours: MarkColours) {
  await expectIcon(mark);
  await expect
    .poll(() =>
      mark.evaluate((element, colours) => {
        const probe = document.createElement('span');
        Object.assign(probe.style, colours);
        element.after(probe);
        const [shown, expected] = [element, probe].map((node) => {
          const {color, backgroundColor} = getComputedStyle(node);
          return `${color} on ${backgroundColor}`;
        });
        probe.remove();
        return shown === expected ? 'as expected' : `${shown}, expected ${expected}`;
      }, colours),
    )
    .toBe('as expected');
}

const GROCERIES_NAME = {
  color: 'var(--color-category-groceries)',
  backgroundColor: 'color-mix(in srgb, var(--color-category-groceries) 12%, var(--color-paper))',
};
const GROCERIES_PAYMENT = {
  color: 'var(--color-paper)',
  backgroundColor: 'var(--color-category-groceries)',
};
const TRANSFER_PAYMENT = {color: 'var(--color-paper)', backgroundColor: 'var(--color-ink-quiet)'};

async function expectGroceryTiles(tileOf: (title: string) => Locator, logo: string) {
  await expectLogo(tileOf('Example Market'), logo);
  await expectMark(tileOf('Example Bakery'), GROCERIES_PAYMENT);
  await expectMark(tileOf('Example Cafe'), GROCERIES_PAYMENT);
}

async function expectTransactionRowSize(
  row: Locator,
  tile: Locator,
  size: {row: number; tile: number},
) {
  const [rowBox, tileBox] = await Promise.all([boxOf(row), boxOf(tile)]);
  expect({width: tileBox.width, height: tileBox.height}).toEqual({
    width: size.tile,
    height: size.tile,
  });
  expect(rowBox.height).toBeGreaterThanOrEqual(size.row);
  expect(rowBox.height).toBeLessThanOrEqual(size.row + 1);
}

async function expectTileBeforeTitle(tile: Locator, title: Locator) {
  const [tileBox, titleBox] = await Promise.all([boxOf(tile), boxOf(title)]);
  expect(tileBox.x + tileBox.width).toBeLessThanOrEqual(titleBox.x);
  expect(tileBox.y).toBeLessThan(titleBox.y + titleBox.height);
  expect(tileBox.y + tileBox.height).toBeGreaterThan(titleBox.y);
}

function watchLogoImages(page: Page) {
  const logoRequests: string[] = [];
  const loadedLogos: {path: string; status: number}[] = [];
  const logoPath = (request: Request) => {
    const {pathname} = new URL(request.url());
    return request.resourceType() === 'image' && pathname.startsWith('/merchant-logos/')
      ? pathname
      : null;
  };
  page.on('request', (request) => {
    const path = logoPath(request);
    if (path) logoRequests.push(path);
  });
  page.on('response', (response) => {
    const path = logoPath(response.request());
    if (path) loadedLogos.push({path, status: response.status()});
  });
  return {logoRequests, loadedLogos};
}

function expectLogosLoaded(
  {logoRequests, loadedLogos}: ReturnType<typeof watchLogoImages>,
  logo: string,
  brokenLogo: string,
) {
  expect(logoRequests).toContain(brokenLogo);
  expect(loadedLogos.filter(({path}) => !path.startsWith(brokenLogo))).toEqual(
    expect.arrayContaining([{path: logo, status: 200}]),
  );
  expect(
    loadedLogos
      .filter(({path}) => !path.startsWith(brokenLogo))
      .every(({status}) => status === 200),
  ).toBe(true);
}

const identityMark = (page: Page) =>
  transactionDetails(page).root.getByTestId('merchant-logo-tile').first();

test.beforeEach(async ({bankData}) => addPayments(bankData));

test("Categorize shows a merchant's mark once its category is known, in that category's colour", async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {transactions: [grocery('2026-09-20', 'Example Bakery', {category: 'NEEDS_REVIEW'})]},
    ],
  });
  await page.setViewportSize({width: 1440, height: 900});
  const release = await holdRequests(page, /\/merchants\/[^/?]+$/);
  const walk = categorizeWalk(page);
  const mark = walk.header.getByTestId('merchant-logo-tile');
  try {
    await page.goto('/transactions?uncategorized=true&oneByOne=true');
    await expect(walk.merchant('Example Bakery')).toBeVisible();
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(mark).toHaveCount(0);
  } finally {
    release();
  }
  await expect(mark).toHaveCSS('background-color', await themeColour(page, 'category-groceries'));
});

test('the Merchant step shows a logo its merchant got after the list loaded', async ({
  page,
  bankData,
}) => {
  const brand = `Example Florist ${randomUUID().slice(0, 8)}`;
  const florist = (merchant: {brand: string; logo?: string}) =>
    bankData({accounts: [{transactions: [grocery('2026-09-20', brand, {merchant})]}]});
  await florist({brand});
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  const row = transactionRow(page, brand);
  await expectIcon(row.tile);
  await florist({brand, logo: RAMP});
  const logo = await logoUrl(page, brand);
  const release = await holdRequests(page, /\/bank-transactions\/[0-9a-f-]{36}$/);
  try {
    await row.open.click();
    const details = transactionDetails(page);
    await details.merchant.click();
    await expect(details.step).toHaveText('Merchant');
    await expectLogo(identityMark(page), logo);
  } finally {
    release();
  }
});

for (const {width, rowSize, identitySize, expectCategoryCell} of [
  {
    width: 1440,
    rowSize: {row: 51, tile: 32},
    identitySize: 42,
    expectCategoryCell: (mark: Locator) => expectMark(mark, GROCERIES_NAME),
  },
  {
    width: 390,
    rowSize: {row: 64, tile: 39},
    identitySize: 53,
    expectCategoryCell: (mark: Locator) => expect(mark).toBeHidden(),
  },
]) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`merchant logo tiles at ${width}px in ${theme}`, () => {
      test.use({viewport: {width, height: 1000}});

      test.beforeEach(async ({page}) => refuseLogo(page, await logoUrl(page, 'Example Cafe')));

      const openListFromCategory = async (page: Page) => {
        await storeTheme(page, theme);
        await page.clock.install({time: new Date('2026-10-01T12:00:00Z')});
        const images = watchLogoImages(page);
        await page.goto('/trends/categories/GROCERIES?period=2026-09-01');
        await expectTheme(page, theme);
        const categoryUrl = page.url();
        await page
          .getByRole('region', {name: 'Transactions'})
          .getByRole('link', {name: 'Open in Transactions', exact: true})
          .click();
        await page.mouse.move(0, 0);
        await expect(page).toHaveURL(/\/transactions\?(.*&)?date=/);
        return {...images, categoryUrl, listUrl: page.url()};
      };

      test('list rows show logos in their own colours, and a solid category mark where there is none or it fails to load', async ({
        page,
      }) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const BROKEN_LOGO = await logoUrl(page, 'Example Cafe');
        const images = await openListFromCategory(page);
        const {logoRequests} = images;
        const listTile = (title: string) => transactionRow(page, title).tile;
        await expectGroceryTiles(listTile, LOGO);
        const requests = logoRequests.length;
        const marketRow = transactionRow(page, 'Example Market');
        await expect(marketRow.line).toContainText('Groceries');
        await expect(marketRow.line.locator('img')).toHaveCount(0);
        await expectCategoryCell(marketRow.categoryMark);
        await expectTileBeforeTitle(
          marketRow.tile,
          marketRow.open.getByText(/^Example Market/).first(),
        );
        await expectTransactionRowSize(marketRow.root, marketRow.tile, rowSize);
        const rowHeights = await page
          .getByRole('listitem')
          .filter({has: page.getByRole('checkbox', {name: /^Select /, includeHidden: true})})
          .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
        expect([...new Set(rowHeights)]).toEqual([rowSize.row]);
        await expectNoHorizontalOverflow(page);
        expect(logoRequests).toHaveLength(requests);
        expectLogosLoaded(images, LOGO, BROKEN_LOGO);
        await test.info().attach(`transactions-${width}-${theme}`, {
          body: await page.screenshot({fullPage: true}),
          contentType: 'image/png',
        });
      });

      test("a payment's details show its logo above the title, and closing them returns to the list they opened over", async ({
        page,
      }) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const BROKEN_LOGO = await logoUrl(page, 'Example Cafe');
        const images = await openListFromCategory(page);
        const {categoryUrl, listUrl} = images;
        const details = transactionDetails(page);
        const transactionTrigger = transactionRow(page, 'Example Market').open;
        await transactionTrigger.click();
        await expect(details.category).toHaveText('CategoryGroceries');
        await expectLogo(identityMark(page), LOGO);
        await animationsSettled(details.root);
        expect(await boxOf(identityMark(page))).toMatchObject({
          width: identitySize,
          height: identitySize,
        });
        await test.info().attach(`inspector-${width}-${theme}`, {
          body: await page.screenshot({fullPage: true}),
          contentType: 'image/png',
        });
        const [tileBox, titleBox] = await Promise.all([
          boxOf(identityMark(page)),
          boxOf(details.heading('Example Market')),
        ]);
        expect(tileBox.y + tileBox.height).toBeLessThanOrEqual(titleBox.y);
        expect(tileBox.x + tileBox.width / 2).toBeCloseTo(titleBox.x + titleBox.width / 2, 0);
        await details.close.click();
        await expect(details.root).toBeHidden();
        await expect(page).toHaveURL(listUrl);
        await expect(transactionTrigger).toBeFocused();
        await page.goBack();
        await expect(page).toHaveURL(categoryUrl);
        await page.goForward();
        await expect(page).toHaveURL(listUrl);
        expectLogosLoaded(images, LOGO, BROKEN_LOGO);
      });

      test('a link to a payment opens its details over the list, and closing them takes the payment out of the address', async ({
        page,
      }) => {
        const {listUrl} = await openListFromCategory(page);
        const details = transactionDetails(page);
        const deepLink = new URL(listUrl);
        deepLink.searchParams.set('transactionId', await transactionId(page, 'Example Market'));
        await page.goto(deepLink.href);
        await expect(details.heading('Example Market')).toBeVisible();
        await details.close.click();
        await expect(details.root).toBeHidden();
        deepLink.searchParams.delete('transactionId');
        await expect(page).toHaveURL(deepLink.href);
      });

      test("Enter opens a payment's details over the list, and Escape closes them with focus and history restored", async ({
        page,
      }) => {
        const {categoryUrl, listUrl} = await openListFromCategory(page);
        const details = transactionDetails(page);
        const transactionTrigger = transactionRow(page, 'Example Market').open;
        await transactionTrigger.press('Enter');
        await expect(details.root).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(details.root).toBeHidden();
        await expect(page).toHaveURL(listUrl);
        await expect(transactionTrigger).toBeFocused();
        await page.goBack();
        await expect(page).toHaveURL(categoryUrl);
        await page.goForward();
        await expect(page).toHaveURL(listUrl);
      });

      test("Back and Forward close and reopen a payment's details over the list", async ({
        page,
      }) => {
        const {listUrl} = await openListFromCategory(page);
        const details = transactionDetails(page);
        await transactionRow(page, 'Example Market').open.click();
        await expect(details.root).toBeVisible();
        await page.goBack();
        await expect(details.root).toBeHidden();
        await expect(page).toHaveURL(listUrl);
        await page.goForward();
        await expect(details.root).toBeVisible();
        await details.close.click();
        await expect(details.root).toBeHidden();
        await expect(page).toHaveURL(listUrl);
      });

      const openAllTransactions = async (page: Page) => {
        const images = await openListFromCategory(page);
        for (const chip of ['Groceries', 'Spending']) await filterChip(page, chip).click();
        await expect(page).not.toHaveURL(/categories|cashFlows/);
        return {images, allUrl: page.url(), transfer: transactionRow(page, 'Example Savings')};
      };

      test('with the filters removed, a transfer shows a grey mark and the other rows their logos', async ({
        page,
      }) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const BROKEN_LOGO = await logoUrl(page, 'Example Cafe');
        const {images, transfer} = await openAllTransactions(page);
        await expectMark(transfer.tile, TRANSFER_PAYMENT);
        await expectTransactionRowSize(transfer.root, transfer.tile, rowSize);
        await expect(
          transactionRow(page, 'Example Stream').tile.first().locator('img'),
        ).toBeVisible();
        await expectLogo(transactionRow(page, 'Example Market').tile, LOGO);
        expectLogosLoaded(images, LOGO, BROKEN_LOGO);
      });

      test("a transfer's other side opens as a step, so Back leads to the transfer and then the list, and Forward to the other side", async ({
        page,
      }) => {
        const {allUrl, transfer} = await openAllTransactions(page);
        const details = transactionDetails(page);
        await transfer.open.click();
        await details.otherSide.click();
        await expect(details.heading('Example Savings top-up')).toBeVisible();
        await page.goBack();
        await expect(details.heading('Example Savings top-up')).toHaveCount(0);
        await expect(details.otherSide).toBeVisible();
        await page.goBack();
        await expect(details.root).toBeHidden();
        await expect(page).toHaveURL(allUrl);
        await page.goForward();
        await expect(details.otherSide).toBeVisible();
        await page.goForward();
        await expect(details.heading('Example Savings top-up')).toBeVisible();
        await details.close.click();
        await expect(details.root).toBeHidden();
        await expect(page).toHaveURL(allUrl);
        await expect(transfer.open).toBeFocused();
      });

      test("a transfer's other side reopened through Forward closes to the list, also after a reload", async ({
        page,
      }) => {
        const {allUrl, transfer} = await openAllTransactions(page);
        const details = transactionDetails(page);
        await transfer.open.click();
        await details.otherSide.click();
        const reopenTopUp = async () => {
          await page.goForward();
          await expect(details.otherSide).toBeVisible();
          await page.goForward();
          await expect(details.heading('Example Savings top-up')).toBeVisible();
        };
        const closeToList = async () => {
          await details.close.click();
          await expect(details.root).toBeHidden();
          await expect(page).toHaveURL(allUrl);
        };
        await expect(details.heading('Example Savings top-up')).toBeVisible();
        await closeToList();
        await reopenTopUp();
        await closeToList();
        await reopenTopUp();
        await page.reload();
        await closeToList();
        await page.goBack();
        await expect(page).not.toHaveURL(allUrl);
        await page.goForward();
        await expect(page).toHaveURL(allUrl);
      });

      const openTrendsCategory = async (page: Page) => {
        await storeTheme(page, theme);
        await page.clock.install({time: new Date('2026-10-01T12:00:00Z')});
        const images = watchLogoImages(page);
        await page.goto('/trends/categories/GROCERIES?period=2026-09-01');
        await expectTheme(page, theme);
        const recent = page.getByRole('region', {name: 'Transactions'});
        const recentRow = (title: string) =>
          rowParts(recent.getByRole('listitem').filter({hasText: title}));
        return {images, categoryUrl: page.url(), recent, recentRow};
      };

      test("the Trends category's rows show the same tiles", async ({page}) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const {recentRow} = await openTrendsCategory(page);
        await expectGroceryTiles((title) => recentRow(title).tile, LOGO);
        await expectTileBeforeTitle(
          recentRow('Example Market').tile,
          recentRow('Example Market')
            .root.getByText(/^Example Market/)
            .first(),
        );
        await expectTransactionRowSize(
          recentRow('Example Market').root,
          recentRow('Example Market').tile,
          rowSize,
        );
        await expectNoHorizontalOverflow(page);
      });

      test('a payment in the Trends category opens its details, and Back leaves them', async ({
        page,
      }) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const {images, categoryUrl, recent, recentRow} = await openTrendsCategory(page);
        const details = transactionDetails(page);
        await expectLogo(recentRow('Example Market').tile, LOGO);
        await recentRow('Example Market').root.getByRole('link').click();
        await expect(details.heading('Example Market')).toBeVisible();
        await page.goBack();
        await expect(page).toHaveURL(categoryUrl);
        await expect(recent).toBeVisible();
        expectLogosLoaded(images, LOGO, await logoUrl(page, 'Example Cafe'));
      });

      test("a merchant's replaced logo loads in place in the Trends category's rows", async ({
        page,
        bankData,
      }) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const BROKEN_LOGO = await logoUrl(page, 'Example Cafe');
        const {images, recentRow} = await openTrendsCategory(page);
        const cafe = recentRow('Example Cafe');
        await expectMark(cafe.tile, GROCERIES_PAYMENT);
        await cafe.root.evaluate((el) => el.setAttribute('data-mounted-row', 'same'));
        await bankData({
          bankName: 'Example Bank',
          accounts: [
            {
              transactions: [
                grocery('2026-05-13', 'Example Cafe', {
                  merchant: {brand: 'Example Cafe', logo: LIGHTER_RAMP},
                }),
              ],
            },
          ],
        });
        const RECOVERED_LOGO = await logoUrl(page, 'Example Cafe');
        expect(RECOVERED_LOGO).not.toBe(BROKEN_LOGO);
        await skipClock(page, 30_000);
        await expectLogo(cafe.tile, RECOVERED_LOGO);
        await expect(cafe.root).toHaveAttribute('data-mounted-row', 'same');
        await test.info().attach(`category-${width}-${theme}`, {
          body: await page.screenshot({fullPage: true}),
          contentType: 'image/png',
        });
        expectLogosLoaded(images, LOGO, BROKEN_LOGO);
      });

      test("Home's coming payments show their merchant's logo", async ({page}) => {
        await storeTheme(page, theme);
        await page.clock.install({time: new Date('2026-10-01T12:00:00Z')});
        await page.goto('/');
        await expectTheme(page, theme);
        const upcoming = page
          .getByRole('main')
          .getByRole('region', {name: 'Upcoming', exact: true})
          .getByRole('listitem')
          .filter({hasText: 'Example Stream'});
        const streamLogo = rowParts(upcoming).tile.locator('img');
        await expect(streamLogo).toHaveAttribute(
          'src',
          `${API_URL}${await logoUrl(page, 'Example Stream')}`,
        );
        await expect
          .poll(() => streamLogo.evaluate((el: HTMLImageElement) => el.naturalWidth))
          .toBe(128);
      });
    });
  }
}

async function transactionId(page: Page, description: string) {
  const response = await page.request.get(`${API_URL}/bank-transactions?limit=100`);
  const {transactions} = (await response.json()) as BankTransactionsResponse;
  return transactions.find((row) => row.displayDescription === description)!.id;
}
