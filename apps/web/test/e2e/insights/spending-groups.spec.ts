import type {Page} from '@playwright/test';
import type {ScopedMerchantRanking} from '@wisp/contracts';

import {HOME_NOW, cashFlowBankData, paid} from '../../data/home-bank-data.data';
import {
  SHOP_COUNT,
  TRIP,
  shopName,
  shopsBankData,
  tagSpendingBankData,
  tagged,
  withRows,
  withTripInMarch,
} from '../../data/spending-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {fulfillJson, holdRequests, rateLimited} from '../../utils/api-mocks';
import {
  byMerchant,
  byTag,
  categoryRows,
  centreOf,
  groupBy,
  openInsights,
  pickComparison,
} from '../../utils/insights';
import {boxOf, storeTheme} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

test.use({timezoneId: 'Europe/Amsterdam'});

const GIFT = {name: 'Example gift', color: 'teal'} as const;
const WORK = {name: 'Work', color: 'teal'} as const;

test('grouping by merchant stays in the address and lists the merchants by share against the chosen comparison, and Category and Back switch between groupings', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(page, bankData, shopsBankData(), '/insights?period=2026-10');
  await expect(page.getByRole('radiogroup', {name: 'Group by'}).getByRole('radio')).toHaveText([
    'Category',
    'Merchant',
  ]);
  await groupBy(page, 'Merchant').click();
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');

  const list = byMerchant(page).getByRole('listitem');
  await expect(list).toHaveCount(10);
  await expect(list.nth(0)).toHaveText(`${shopName(0)}12%€400+€100`);
  await expect(list.nth(1)).toHaveText(`${shopName(1)}12%€380New`);
  await expect(list.nth(2)).toHaveText(`${shopName(2)}11%€360`);
  const slices = byMerchant(page).getByRole('group', {name: 'Share by merchant'});
  await expect(slices.getByRole('link')).toHaveCount(7);
  await expect(slices.getByRole('img')).toHaveAccessibleName('207 other merchants, €924, 28%');
  await expect(centreOf(byMerchant(page))).toHaveText(`Biggest change${shopName(1)}+€380`);

  await pickComparison(page, 'Previous month');
  await expect(list.nth(0)).toHaveText(`${shopName(0)}12%€400−€100`);
  await pickComparison(page, 'Usual month');
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');

  await groupBy(page, 'Category').click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  await expect(categoryRows(page).first()).toContainText('Shopping');
  await page.goBack();
  await expect(list.first()).toContainText(shopName(0));
});

test('All merchants lists every merchant in place, keeping the first ten where they were and focus on the eleventh', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(page, bankData, shopsBankData(), '/insights?period=2026-10&by=merchant');
  const list = byMerchant(page).getByRole('listitem');
  const all = byMerchant(page).getByRole('button', {name: `All ${SHOP_COUNT} merchants`});
  const before = await Promise.all([boxOf(list.nth(0)), boxOf(list.nth(9))]);
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(SHOP_COUNT);
  await expect(list.nth(10).getByRole('link')).toBeFocused();
  expect(await Promise.all([boxOf(list.nth(0)), boxOf(list.nth(9))])).toEqual(before);
  await expect(list.last()).toContainText(/^Example \w+ Shop<1%€1New$/);
  await expect(all).toHaveCount(0);
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');
});

test('a merchant opens beside the full list, says when it could not load, and closing takes it out of the address', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(page, bankData, shopsBankData(), '/insights?period=2026-10&by=merchant');
  const list = byMerchant(page).getByRole('listitem');
  await byMerchant(page)
    .getByRole('button', {name: `All ${SHOP_COUNT} merchants`})
    .click();
  await expect(list).toHaveCount(SHOP_COUNT);
  await rateLimited(page, /\/merchants\/(?!ranking)[^/?]+(\?|$)/, {
    body: {statusCode: 429, message: 'Too Many Requests'},
  });
  await list.nth(1).getByRole('link').click();
  await expect(page).toHaveURL(/^[^?]+\?period=2026-10&by=merchant&merchant=[^&]+$/);
  const details = page.getByRole('complementary', {name: 'Merchant'});
  await expect(details.getByRole('alert')).toContainText("Couldn't load this merchant");
  expect(await countAfterToasts(page, page.getByText("Couldn't load this merchant"))).toBe(1);
  await expect(list.nth(1).getByRole('link')).toHaveAttribute('aria-current', 'page');
  await expect(list).toHaveCount(SHOP_COUNT);
  await details.getByRole('button', {name: 'Close'}).click();
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');
  await expect(details).toHaveCount(0);
});

const LIGHTNESS = {light: 0.56, dark: 0.765};
const LOGO_COLORS = ['#cc3322', '#dd2c20', '#ffdd00', '#102a83', '#a08a78', null];

async function withLogoColors(page: Page) {
  // eslint-disable-next-line wisp-playwright/mock-helper -- logo colours come from the logo download job, which test data doesn't run
  await page.route('**/merchant-logos/**', (route) => route.fulfill({status: 404}));
  // eslint-disable-next-line wisp-playwright/mock-helper -- as above
  await page.route('**/merchants/ranking?**', async (route) => {
    const ranking = (await (await route.fetch()).json()) as ScopedMerchantRanking;
    return fulfillJson<ScopedMerchantRanking>(route, {
      ...ranking,
      merchants: ranking.merchants.map((merchant, index) =>
        index < LOGO_COLORS.length
          ? {
              ...merchant,
              logoUrl: `/merchant-logos/${merchant.id}/v1`,
              logoColor: LOGO_COLORS[index],
            }
          : merchant,
      ),
    });
  });
}

for (const theme of ['light', 'dark'] as const)
  test(`in ${theme}, brand logos give each merchant's slice its logo's hue at one lightness, and category logos one neutral shade`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    await storeTheme(page, theme);
    await bankData(shopsBankData());
    await page.clock.setFixedTime(HOME_NOW);
    await withLogoColors(page);
    const slices = byMerchant(page).getByRole('group', {name: 'Share by merchant'});
    const strokes = async () => {
      await expect(slices.getByRole('link')).toHaveCount(7);
      return slices
        .locator(':is(a, g) circle:not([stroke="transparent"])')
        .evaluateAll((circles) => circles.map((circle) => getComputedStyle(circle).stroke));
    };

    await page.goto('/insights?period=2026-10&by=merchant');
    const [neutral, ...others] = await strokes();
    const rest = others.pop();
    expect(new Set(others)).toEqual(new Set([neutral]));
    expect(rest).not.toBe(neutral);

    await page.evaluate(() => localStorage.setItem('merchant-logo-style', 'brand'));
    await page.reload();
    const branded = await strokes();
    const oklch = branded.slice(0, 5).map((stroke) => {
      const [lightness, chroma, hue] = stroke
        .match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/)!
        .slice(1)
        .map(Number);
      return {lightness, chroma, hue};
    });
    expect(oklch.map((color) => color.lightness)).toEqual(Array(5).fill(LIGHTNESS[theme]));
    for (const [index, hue] of [30, 29, 98, 266, 61].entries())
      expect(Math.abs(oklch[index].hue - hue), LOGO_COLORS[index]!).toBeLessThan(3);
    expect(oklch.slice(0, 4).map(({chroma}) => chroma)).toEqual(Array(4).fill(0.13));
    expect(oklch[4].chroma).toBeLessThan(0.05);
    expect(branded.slice(5)).toEqual([neutral, neutral, rest]);

    await slices.getByRole('link').nth(1).focus();
    await expect(centreOf(byMerchant(page))).toContainText(shopName(1));
    await expect(byMerchant(page).getByRole('listitem').nth(1)).toContainText(shopName(1));
  });

test('grouping by tag shows how much of the period is tagged and each tag’s share and change, and opens a tag’s transactions in the period', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(page, bankData, tagSpendingBankData(), '/insights');
  await groupBy(page, 'Tag').click();
  await expect(page).toHaveURL('/insights?by=tag');
  const list = byTag(page).getByRole('listitem');
  const centre = centreOf(byTag(page));
  await expect(list).toHaveText(['Lisbon trip20%€240+€150']);
  await expect(centre).toHaveText('Lisbon trip€24020% of spending');

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(centre).toHaveText('Tagged€70026% of spending');
  await expect(list).toHaveCount(10);
  await list.first().hover();
  await expect(centre).toHaveText('Example tag 2€1104% of spending');
  const all = byTag(page).getByRole('button', {name: 'All 12 tags'});
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(12);
  await expect(list.nth(10).getByRole('link')).toBeFocused();
  await expect(list.last()).toHaveText('Example tag 12−€40New');
  await page.keyboard.press('Tab');
  await expect(centre).toHaveText('Example tag 12−€40');

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(list).toHaveText(['Lisbon trip4%€90+€30']);
  await page.goBack();
  await page.goBack();

  const listed = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname.endsWith('/bank-transactions') &&
      new URL(request.url()).searchParams.has('filter[tagIds][]'),
  );
  await byTag(page).getByRole('link').click();
  const filter = new URL((await listed).url()).searchParams;
  expect(filter.getAll('filter[tagIds][]')).toHaveLength(1);
  expect(filter.get('filter[date][from]')).toBe('2026-11-01');
  expect(filter.get('filter[date][to]')).toBe('2026-11-05');
  await expect(transactionList(page).rows).toHaveCount(1);
  await expect(transactionList(page).rows).toContainText('Example Hotel');
});

test('the ring shows what is tagged, not the only tag listed, when a refund cancels another tag out', async ({
  page,
  bankData,
}) => {
  const data = withRows(
    cashFlowBankData(),
    tagged(paid('2026-11-02', '-240.00', 'Example Hotel', 'TRAVEL'), TRIP, GIFT),
    tagged(paid('2026-11-03', '240.00', 'Example Return', 'REFUND'), GIFT),
  );
  await openInsights(page, bankData, data, '/insights?by=tag');
  const centre = centreOf(byTag(page));
  await expect(byTag(page).getByRole('listitem')).toHaveText([/^Lisbon trip/]);
  await expect(centre).toHaveText('Tagged€0');
  await byTag(page).getByRole('link').hover();
  await expect(centre).toHaveText('Lisbon trip€24017% of spending');
});

test('the ring shows what is tagged when one refund cancels every tag out', async ({
  page,
  bankData,
}) => {
  const data = withRows(
    cashFlowBankData(),
    tagged(paid('2026-11-02', '-60.00', 'Example Hotel', 'TRAVEL'), TRIP),
    tagged(paid('2026-11-02', '-60.00', 'Example Florist', 'GIFTS_AND_DONATIONS'), GIFT),
    tagged(paid('2026-11-03', '60.00', 'Example Return', 'REFUND'), TRIP, GIFT),
  );
  await openInsights(page, bankData, data, '/insights?by=tag');
  await expect(centreOf(byTag(page))).toHaveText('Tagged€605% of spending');
  await expect(byTag(page).getByText('No tagged spending in this period.')).toHaveCount(0);
});

test('when the period’s spending can’t be read, the tags show their amounts and an empty ring', async ({
  page,
  bankData,
}) => {
  await bankData(tagSpendingBankData());
  await page.clock.setFixedTime(HOME_NOW);
  await rateLimited(page, '**/bank-transactions/period-spending?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
  });
  await page.goto('/insights?by=tag');
  await expect(byTag(page).getByRole('listitem')).toHaveText(['Lisbon trip€240']);
  const centre = centreOf(byTag(page));
  await expect(centre).toHaveText('Lisbon trip€240');
  await expect(centre.locator('xpath=..').locator('circle').last()).toHaveAttribute(
    'stroke-dasharray',
    /^0 /,
  );
});

test('a month of refunds only shows what is tagged without a share', async ({page, bankData}) => {
  const data = withRows(
    cashFlowBankData({spending: (month) => (month === '2026-11' ? {} : {GROCERIES: 500})}),
    tagged(paid('2026-11-02', '110.00', 'Example Return', 'REFUND'), TRIP),
    tagged(paid('2026-11-03', '40.00', 'Example Return', 'REFUND'), WORK),
  );
  await openInsights(page, bankData, data, '/insights?by=tag');
  await expect(byTag(page).getByRole('listitem')).toHaveCount(2);
  await expect(centreOf(byTag(page))).toHaveText('Tagged−€150');
});

test('the tags wait for the period’s spending, which their shares are measured against', async ({
  page,
  bankData,
}) => {
  await bankData(tagSpendingBankData());
  await page.clock.setFixedTime(HOME_NOW);
  const release = await holdRequests(page, '**/bank-transactions/period-spending?**');
  const tags = page.waitForResponse('**/tags/spending?**');
  try {
    await page.goto('/insights?by=tag');
    await (await tags).finished();
    await expect(page.getByText('Loading spending by tag')).toBeVisible();
    await expect(byTag(page)).not.toContainText('Lisbon trip');
  } finally {
    release();
  }
  await expect(byTag(page).getByRole('listitem')).toHaveText(['Lisbon trip20%€240+€150']);
});

for (const {by, read, section, shows} of [
  {by: 'merchant', read: '**/merchants/ranking?**', section: byMerchant, shows: 'Example Landlord'},
  {
    by: 'tag',
    read: '**/tags/spending?**',
    section: byTag,
    shows: 'No tagged spending in this period.',
  },
])
  test(`spending by ${by} that fails to load says so and loads again on request`, async ({
    page,
    bankData,
  }) => {
    await bankData(withTripInMarch());
    await page.clock.setFixedTime(HOME_NOW);
    let failing = true;
    await rateLimited(page, read, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
    await page.goto(`/insights?period=2026-10&by=${by}`);
    await expect(section(page).getByRole('alert')).toContainText(`Couldn't load your ${by}s`);
    expect(await countAfterToasts(page, page.getByText(`Couldn't load your ${by}s`))).toBe(1);
    failing = false;
    await section(page).getByRole('button', {name: 'Try again'}).click();
    await expect(section(page).getByRole('alert')).toHaveCount(0);
    await expect(section(page)).toContainText(shows);
  });
