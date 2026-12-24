import type {Locator, Page, Request} from '@playwright/test';
import type {
  BankTransactionsResponse,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {
  API_URL,
  expect,
  rowParts,
  settingsDialog,
  test,
  transactionDetails,
  transactionRow,
} from '../../fixtures';
import {skipClock} from '../../utils/clock';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {filterChip} from '../../utils/transaction-filters';

async function storeCategoryLogos(page: Page) {
  await page.addInitScript(() => localStorage.setItem('merchant-logo-style', 'category'));
}

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const RAMP =
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAA9ElEQVR42u3dUQ0AIAxDwWlCE5rQhKshoh9LyD0JPQGt1mhlAgAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAADQEMDNOlk7a2VVEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAODQuT1qCwAAAAIAQAAACAAAAQAgAAAEAIAAABAAAAIAQAB+7QFOSZz9C1DlZwAAAABJRU5ErkJggg==';
const LIGHTER_RAMP =
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAA9UlEQVR42u3dQQ0AIBADwXujCU1oQhOGQEQfl5BZCR0BravWygQAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAoCaAk7WzVtbMGkEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAQ+frUVsAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAAC8GsPijBsOXKKZtsAAAAASUVORK5CYII=';
const SEPTEMBER = `/transactions?date=${encodeURIComponent(
  JSON.stringify({from: '2026-09-01', to: '2026-09-30'}),
)}`;
const BLANK =
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAwklEQVR42u3RMQEAAAzCMPybBhnbkUpoUp0WCwAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAD40lOlLMgbApgMAAAAASUVORK5CYII=';
const SAVINGS_IBAN = 'NL91ABNA0417164300';

const GROCERIES = 'category-groceries';
type Theme = 'light' | 'dark';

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

async function expectLogo(tile: Locator, src: string) {
  const image = tile.locator('img');
  await expect(image).toHaveAttribute('src', `${API_URL}${src}/mask-v3`);
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(128);
  // Browsers: an ordinary image request sends the cross-origin API session; an anonymous CORS one does not.
  expect(await image.evaluate((el: HTMLImageElement) => el.crossOrigin)).toBeNull();
  await expectTint(tile, GROCERIES);
}

async function expectTintedPixels(tile: Locator, theme: Theme, border = 1) {
  const columns = [8, 22, 43, 64, 85, 106];
  const alpha = await tile.locator('img').evaluate(async (image: HTMLImageElement, columns) => {
    const mask = await createImageBitmap(
      await (await fetch(image.src, {credentials: 'include'})).blob(),
    );
    const canvas = new OffscreenCanvas(mask.width, mask.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(mask, 0, 0);
    return columns.map((x) => context.getImageData(x, mask.height / 2, 1, 1).data[3]);
  }, columns);
  expect(alpha.some((a) => a > 0 && a < 255)).toBe(true);
  const screenshot = await tile.screenshot({scale: 'css', animations: 'disabled'});
  const pixels = await tile.page().evaluate(
    async ({base64, columns, border}) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return columns.map((sourceX) => {
        const x = border + Math.floor((sourceX * (image.width - 2 * border)) / 128);
        return Array.from(context.getImageData(x, Math.floor(image.height / 2), 1, 1).data);
      });
    },
    {base64: screenshot.toString('base64'), columns, border},
  );
  const ink = (await themeColour(tile.page(), GROCERIES)).match(/\d+/g)!.map(Number);
  const field = pixels[0].slice(0, 3);
  const expected = alpha.map((a) => [
    ...ink.map((channel, i) => Math.round((channel * a) / 255 + field[i] * (1 - a / 255))),
    255,
  ]);
  const {x, y} = await boxOf(tile);
  // Browsers: a tile drawn at a fractional position is resampled, which moves a channel by up to 2.
  const tolerance = Number.isInteger(x) && Number.isInteger(y) ? 1 : 2;
  for (let i = 0; i < pixels.length; i++) {
    for (let channel = 0; channel < 4; channel++) {
      expect(Math.abs(pixels[i][channel] - expected[i][channel])).toBeLessThanOrEqual(tolerance);
    }
  }
  await test.info().attach(`tinted-tile-${theme}`, {body: screenshot, contentType: 'image/png'});
  await test.info().attach(`composited-alpha-${theme}`, {
    body: JSON.stringify({theme, alpha, pixels, expected}),
    contentType: 'application/json',
  });
}

/** Chromium: reports the mixes in oklab. */
async function expectTint(tile: Locator, token: string) {
  await expect(tile).toHaveCSS('color', await themeColour(tile.page(), token));
  await expect(tile).toHaveCSS('background-color', /[/,] 0\.1\)$/);
  await expect(tile).toHaveCSS('border-color', /[/,] 0\.3\)$/);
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

const GROCERIES_MARK = {
  color: 'var(--color-category-groceries)',
  backgroundColor: 'color-mix(in srgb, var(--color-category-groceries) 12%, var(--color-paper))',
};
const TRANSFER_MARK = {color: 'var(--color-ink-soft)', backgroundColor: 'var(--color-surface)'};

async function expectGroceryTiles(tileOf: (title: string) => Locator, theme: Theme, logo: string) {
  await expectLogo(tileOf('Example Market'), logo);
  await expectTintedPixels(tileOf('Example Market'), theme);
  await expectIcon(tileOf('Example Bakery'));
  await expectTint(tileOf('Example Bakery'), GROCERIES);
  await expectIcon(tileOf('Example Cafe'));
  await expectTint(tileOf('Example Cafe'), GROCERIES);
}

async function expectGroceryRowTiles(
  tileOf: (title: string) => Locator,
  theme: Theme,
  logo: string,
) {
  await expectLogo(tileOf('Example Market'), logo);
  await expectTintedPixels(tileOf('Example Market'), theme, 0);
  await expectMark(tileOf('Example Bakery'), GROCERIES_MARK);
  await expectIcon(tileOf('Example Cafe'));
  await expectTint(tileOf('Example Cafe'), GROCERIES);
}

async function expectTransactionRowSize(row: Locator, tile: Locator, size = {row: 60, tile: 36}) {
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

async function chooseTheme(page: Page, theme: Theme) {
  const settings = settingsDialog(page);
  await settings.open();
  await settings.section('Appearance').click();
  await settings.root
    .getByRole('radio', {name: theme === 'light' ? 'Light' : 'Dark', exact: true})
    .click();
  await expectTheme(page, theme);
  await settings.close.click();
  await expect(settings.root).toBeHidden();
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

function expectMaskLogos(
  {logoRequests, loadedLogos}: ReturnType<typeof watchLogoImages>,
  logo: string,
  brokenLogo: string,
) {
  expect(logoRequests.every((path) => path.endsWith('/mask-v3'))).toBe(true);
  expect(logoRequests).toContain(`${brokenLogo}/mask-v3`);
  expect(loadedLogos.filter(({path}) => !path.startsWith(brokenLogo))).toEqual(
    expect.arrayContaining([{path: `${logo}/mask-v3`, status: 200}]),
  );
  expect(
    loadedLogos
      .filter(({path}) => !path.startsWith(brokenLogo))
      .every(({status}) => status === 200),
  ).toBe(true);
}

const identityMark = (page: Page) =>
  transactionDetails(page).title.locator('xpath=preceding-sibling::*[1]/*[1]/*[1]');

test.beforeEach(async ({bankData}) => addPayments(bankData));

for (const {width, listSize, dayRowSize, identitySize, expectCategoryCell} of [
  {
    width: 1440,
    listSize: {row: 51, tile: 32},
    dayRowSize: {row: 51, tile: 32},
    identitySize: 42,
    expectCategoryCell: (mark: Locator) => expectMark(mark, GROCERIES_MARK),
  },
  {
    width: 390,
    listSize: {row: 64, tile: 32},
    dayRowSize: {row: 64, tile: 39},
    identitySize: 53,
    expectCategoryCell: (mark: Locator) => expect(mark).toBeHidden(),
  },
]) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`merchant logo tiles at ${width}px in ${theme}`, () => {
      test.use({viewport: {width, height: 1000}});

      test.beforeEach(({page}) => storeCategoryLogos(page));

      const openListFromCategory = async (page: Page) => {
        await storeTheme(page, theme);
        await page.clock.install({time: new Date('2026-10-01T12:00:00Z')});
        const images = watchLogoImages(page);
        await page.goto('/trends/categories/GROCERIES?period=2026-09');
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

      test('list rows show alpha logos in their category colour', async ({page}) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const BROKEN_LOGO = await logoUrl(page, 'Example Cafe');
        const images = await openListFromCategory(page);
        const {logoRequests} = images;
        const listTile = (title: string) => transactionRow(page, title).tile;
        await expectGroceryRowTiles(listTile, theme, LOGO);
        const maskRequests = logoRequests.length;
        const marketRow = transactionRow(page, 'Example Market');
        await expect(marketRow.line).toContainText('Groceries');
        await expect(marketRow.line.locator('img')).toHaveCount(0);
        await expectCategoryCell(marketRow.categoryMark);
        await expectTileBeforeTitle(
          marketRow.tile,
          marketRow.open.getByText(/^Example Market/).first(),
        );
        await expectTransactionRowSize(marketRow.root, marketRow.tile, listSize);
        const rowHeights = await page
          .getByRole('listitem')
          .filter({has: page.getByRole('checkbox', {name: /^Select /, includeHidden: true})})
          .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
        expect([...new Set(rowHeights)]).toEqual([listSize.row]);
        await expectNoHorizontalOverflow(page);
        expect(logoRequests).toHaveLength(maskRequests);
        expectMaskLogos(images, LOGO, BROKEN_LOGO);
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
        await expectTintedPixels(identityMark(page), theme);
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
        expectMaskLogos(images, LOGO, BROKEN_LOGO);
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

      test('with the filters removed, a transfer shows a plain mark and the other rows their masked logos', async ({
        page,
      }) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const BROKEN_LOGO = await logoUrl(page, 'Example Cafe');
        const {images, transfer} = await openAllTransactions(page);
        await expectMark(transfer.tile, TRANSFER_MARK);
        await expectTransactionRowSize(transfer.root, transfer.tile, dayRowSize);
        await expect(
          transactionRow(page, 'Example Stream').tile.first().locator('img'),
        ).toBeVisible();
        await expectLogo(transactionRow(page, 'Example Market').tile, LOGO);
        expectMaskLogos(images, LOGO, BROKEN_LOGO);
      });

      test("a transfer's other side opens in its details in place, so Back leads to the list and Forward to the other side", async ({
        page,
      }) => {
        const {allUrl, transfer} = await openAllTransactions(page);
        const details = transactionDetails(page);
        await transfer.open.click();
        await details.otherSide.click();
        await expect(details.heading('Example Savings top-up')).toBeVisible();
        await page.goBack();
        await expect(details.root).toBeHidden();
        await expect(page).toHaveURL(allUrl);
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
        await page.goto('/trends/categories/GROCERIES?period=2026-09');
        await expectTheme(page, theme);
        const recent = page.getByRole('region', {name: 'Transactions'});
        const recentRow = (title: string) =>
          rowParts(recent.getByRole('listitem').filter({hasText: title}));
        return {images, categoryUrl: page.url(), recent, recentRow};
      };

      test("the Trends category's rows show the same tiles", async ({page}) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const {recentRow} = await openTrendsCategory(page);
        await expectGroceryTiles((title) => recentRow(title).tile, theme, LOGO);
        await expectTileBeforeTitle(
          recentRow('Example Market').tile,
          recentRow('Example Market').root.getByText('Example Market', {exact: true}),
        );
        await expectTransactionRowSize(
          recentRow('Example Market').root.getByRole('link'),
          recentRow('Example Market').tile,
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
        expectMaskLogos(images, LOGO, await logoUrl(page, 'Example Cafe'));
      });

      test("a merchant's replaced logo loads in place in the Trends category's rows", async ({
        page,
        bankData,
      }) => {
        const LOGO = await logoUrl(page, 'Example Market');
        const BROKEN_LOGO = await logoUrl(page, 'Example Cafe');
        const {images, recentRow} = await openTrendsCategory(page);
        const cafe = recentRow('Example Cafe');
        await expectIcon(cafe.tile);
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
        expectMaskLogos(images, LOGO, BROKEN_LOGO);
      });

      test("Home's coming payments show their merchant's logo", async ({page}) => {
        await storeTheme(page, theme);
        await page.clock.install({time: new Date('2026-10-01T12:00:00Z')});
        await page.goto('/');
        await expectTheme(page, theme);
        const upcoming = page
          .getByRole('main')
          .getByRole('region', {name: 'Coming up', exact: true})
          .getByRole('listitem')
          .filter({hasText: 'Example Stream'});
        const streamLogo = rowParts(upcoming).tile.locator('img');
        await expect(streamLogo).toHaveAttribute(
          'src',
          `${API_URL}${await logoUrl(page, 'Example Stream')}/mask-v3`,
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

test('a theme chosen in Settings recolours the logos of the open list without loading them again', async ({
  page,
}) => {
  const LOGO = await logoUrl(page, 'Example Market');
  await storeCategoryLogos(page);
  await storeTheme(page, 'light');
  const {logoRequests} = watchLogoImages(page);
  await page.goto(SEPTEMBER);
  await expectTheme(page, 'light');
  const tileOf = (title: string) => transactionRow(page, title).tile;
  await expectGroceryRowTiles(tileOf, 'light', LOGO);
  const loaded = logoRequests.length;
  const image = tileOf('Example Market').locator('img');
  await image.evaluate((el) => el.setAttribute('data-loaded-mask', 'same'));
  for (const theme of ['dark', 'light'] as const) {
    await chooseTheme(page, theme);
    await expectGroceryRowTiles(tileOf, theme, LOGO);
    await expect(image).toHaveAttribute('data-loaded-mask', 'same');
  }
  expect(logoRequests).toHaveLength(loaded);
});

test.describe('merchant logo style', () => {
  test.use({viewport: {width: 1440, height: 1000}});

  test('logos show in brand colours on a plate, and Category colours in Appearance tints them on every visit until changed back', async ({
    page,
  }) => {
    const LOGO = await logoUrl(page, 'Example Market');
    await storeTheme(page, 'light');
    await page.clock.install({time: new Date('2026-10-01T12:00:00Z')});

    const tileOf = (title: string) => transactionRow(page, title).tile;
    const image = tileOf('Example Market').locator('img');
    const expectBrandLogo = async () => {
      await expect(image).toHaveAttribute('src', `${API_URL}${LOGO}`);
      await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(128);
      await expect(image).toHaveCSS('filter', 'none');
      await expect(tileOf('Example Market')).toHaveCSS(
        'background-color',
        await themeColour(page, 'bank-logo-plate'),
      );
      await expectMark(tileOf('Example Bakery'), GROCERIES_MARK);
    };
    await page.goto(SEPTEMBER);
    await expectBrandLogo();

    await page.goto('/settings/appearance');
    await expectTheme(page, 'light');
    await expect(
      page.getByRole('radiogroup', {name: 'Merchant logos'}).getByRole('radio'),
    ).toHaveText(['Category colours', 'Brand colours']);
    const category = page.getByRole('radio', {name: 'Category colours'});
    const brand = page.getByRole('radio', {name: 'Brand colours'});
    await expect(brand).toHaveAttribute('aria-checked', 'true');
    const boxes = async () => ({
      category: await category.boundingBox(),
      brand: await brand.boundingBox(),
    });
    const before = await boxes();
    await category.click();
    await expect(category).toHaveAttribute('aria-checked', 'true');
    expect(layoutShifts(before, await boxes())).toEqual([]);
    await category.click();
    await expect(category).toHaveAttribute('aria-checked', 'true');

    await page.goto(SEPTEMBER);
    await expectLogo(tileOf('Example Market'), LOGO);
    await page.reload();
    await expectLogo(tileOf('Example Market'), LOGO);

    await page.goto('/settings/appearance');
    await expect(category).toHaveAttribute('aria-checked', 'true');
    await brand.click();
    await page.goto(SEPTEMBER);
    await expectBrandLogo();
  });
});
