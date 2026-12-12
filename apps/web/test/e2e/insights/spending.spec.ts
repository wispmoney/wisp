import type {Page} from '@playwright/test';
import type {PeriodSpending, TagSpending, TagWithCount} from '@wisp/contracts';

import {
  homeHistory,
  mockSyntheticHome,
  rankedMerchant,
  rankingPage,
} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {boxOf, storeTheme} from '../../utils/layout';

// Every response is synthetic: these checks never read or mutate a shared API stack.
test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const figure = (page: Page) => page.getByTestId('spending-figure');
const categories = (page: Page) => page.getByRole('region', {name: 'By category'});
const rows = (page: Page) => categories(page).getByRole('listitem');
const donut = (page: Page) => categories(page).getByRole('group', {name: 'Share by category'});
const merchants = (page: Page) => page.getByRole('region', {name: 'By merchant'});
const tagged = (page: Page) => page.getByRole('region', {name: 'By tag'});
const groupBy = (page: Page, name: string) =>
  page.getByRole('radiogroup', {name: 'Group by'}).getByRole('radio', {name});

const SHOPS = Array.from({length: 214}, (_, index) =>
  rankedMerchant(
    `k_${String(index + 1).padStart(32, '0')}`,
    `Example Shop ${index + 1}`,
    index < 10 ? `${400 - index * 20}.00` : '1.00',
    {mainCategory: index === 0 ? 'GROCERIES' : null},
  ),
);
// Shop 1 spends a third more than usual, Shop 2 is new, and Shop 3 moved by less than a fifth.
Object.assign(SHOPS[0], {usual: '300.00', previous: '500.00'});
Object.assign(SHOPS[1], {usual: '0.00', previous: '0.00', isNew: true});
Object.assign(SHOPS[2], {usual: '350.00', previous: '350.00'});

const TRIP: TagWithCount = {
  id: '00000000-0000-4000-8000-00000000f001',
  name: 'Lisbon trip',
  color: 'teal',
  transactionCount: 4,
};
const compareWith = (page: Page) => page.getByRole('combobox', {name: 'Compare with'});

async function pickComparison(page: Page, name: string) {
  await compareWith(page).click();
  await page.getByRole('option', {name}).click();
}

test('stepping to a month, changing the comparison and opening a category each stay in the address, and Back returns to them', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  await page.goto('/insights');

  // November has only its rent so far, the same as every month's by the 5th.
  await expect(page.getByRole('radio', {name: 'Spending'})).toBeChecked();
  await expect(figure(page)).toHaveText(
    'Spent in November 2026, up to 5 Nov€1,200About the same as usual by 5 Nov',
  );
  await expect(page.getByRole('button', {name: 'Next month'})).toBeDisabled();

  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  // Usual averages April to September, and March's flight is in none of them.
  await expect(figure(page)).toHaveText('Spent in October 2026€2,000About the same as usual');
  for (let step = 0; step < 7; step++) await previous.click();
  await expect(page).toHaveURL('/insights?period=2026-03');
  await expect(figure(page)).toHaveText('Spent in March 2026€3,500€1,500 more than usual');
  await expect(rows(page)).toHaveText([
    'Travel43%€1,500New',
    'Housing and utilities34%€1,200',
    'Groceries14%€500',
    'Shopping6%€200',
    'Transportation2%€60',
    'Entertainment1%€30',
    'Health and fitness<1%€10',
  ]);

  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(page).toHaveURL('/insights?period=2026-04');
  await pickComparison(page, 'Previous month');
  await expect(page).toHaveURL('/insights?period=2026-04&compare=previous');
  await expect(figure(page)).toHaveText('Spent in April 2026€2,000€1,500 less than March');
  await pickComparison(page, 'Same month last year');
  await expect(page).toHaveURL('/insights?period=2026-04&compare=lastYear');
  await expect(figure(page)).toHaveText('Spent in April 2026€2,000About the same as April 2025');

  await rows(page).filter({hasText: 'Groceries'}).getByRole('link').click();
  await expect(page).toHaveURL('/insights/categories/GROCERIES?period=2026-04&compare=lastYear');
  await expect(
    page.getByRole('radiogroup', {name: 'Period'}).getByRole('radio', {name: 'April 2026'}),
  ).toBeChecked();
  await expect(page.getByTestId('category-figure').first()).toHaveText('Spent€500');

  await page.goBack();
  await expect(figure(page)).toHaveText('Spent in April 2026€2,000About the same as April 2025');
  await page.goBack();
  await expect(page).toHaveURL('/insights?period=2026-04&compare=previous');
  await expect(compareWith(page)).toHaveText('Previous month');
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL('/insights?period=2026-03');
  await expect(figure(page)).toContainText('€1,500 more than usual');
});

const MANY = {
  HOUSING_AND_UTILITIES: 1200,
  GROCERIES: 500,
  SHOPPING: 200,
  EATING_OUT: 100,
  TRANSPORTATION: 60,
  ENTERTAINMENT: 30,
  HEALTH: 25,
  PERSONAL_CARE: 15,
  GIFTS_AND_DONATIONS: 10,
};

test('the donut shows the biggest change at rest, and a slice shows itself on the way to the page its row opens', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page, {
    history: homeHistory({
      spending: (month) => {
        if (month === '2026-11') return {HOUSING_AND_UTILITIES: 1200};
        // Housing moves under a fifth of its usual, and Personal care under 0.5% of the usual month.
        return month === '2026-10'
          ? {...MANY, HOUSING_AND_UTILITIES: 1300, GROCERIES: 800, PERSONAL_CARE: 23, REFUND: -40}
          : {...MANY};
      },
    }),
  });
  await page.goto('/insights?period=2026-10');

  const centre = page.getByTestId('donut-centre');
  await expect(centre).toHaveText('Biggest changeGroceries+€300');
  // Seven slices and the rest together; the refund took nothing, so it has a row and no slice.
  await expect(rows(page)).toHaveCount(10);
  await expect(rows(page).first()).toHaveText('Housing and utilities51%€1,300');
  await expect(rows(page).nth(1)).toHaveText('Groceries31%€800+€300');
  await expect(rows(page).filter({hasText: 'Personal care'})).toHaveText('Personal care1%€23');
  await expect(rows(page).last()).toHaveText('Refund−€40');
  await expect(donut(page).getByRole('link')).toHaveCount(7);
  const rest = donut(page).getByRole('img');
  await expect(rest).toHaveAccessibleName('2 other categories, €33, 1%');

  const groceries = donut(page).getByRole('link', {name: 'Groceries, €800, 31%'});
  await groceries.focus();
  await expect(centre).toHaveText('Groceries€80031%');
  await rest.focus();
  await expect(centre).toHaveText('2 other categories€331%');
  await rows(page).filter({hasText: 'Shopping'}).hover();
  await expect(centre).toHaveText('Shopping€2008%');
  await page.getByRole('heading', {name: 'Insights'}).hover();
  await expect(centre).toHaveText('Biggest changeGroceries+€300');

  await groceries.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/insights/categories/GROCERIES?period=2026-10');
  await page.getByRole('main').getByRole('link', {name: 'Insights', exact: true}).click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  // The ring's widest arc is Housing's; its right edge is three o'clock from the centre.
  const box = await boxOf(donut(page));
  await page.mouse.click(box.x + box.width * 0.92, box.y + box.height * 0.5);
  await expect(page).toHaveURL('/insights/categories/HOUSING_AND_UTILITIES?period=2026-10');
});

test.describe('on a touch screen', () => {
  test.use({hasTouch: true, viewport: {width: 390, height: 844}});

  test('the first tap on a slice shows it and the second opens it', async ({page}) => {
    await mockSyntheticHome(page);
    await page.goto('/insights?period=2026-10');
    const centre = page.getByTestId('donut-centre');
    const box = await boxOf(donut(page));
    const tap = () => page.touchscreen.tap(box.x + box.width * 0.92, box.y + box.height * 0.5);
    await tap();
    await expect(centre).toHaveText('Housing and utilities€1,20060%');
    await expect(page).toHaveURL('/insights?period=2026-10');
    await tap();
    await expect(page).toHaveURL('/insights/categories/HOUSING_AND_UTILITIES?period=2026-10');
  });
});

test('a year adds up its months, compares through the same day, and opens its categories for the year', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  await page.goto('/insights?period=2025-08&compare=lastYear');
  const unit = page.getByRole('radiogroup', {name: 'Period'});

  // August 2024 is before the history, so there is nothing to compare with.
  await expect(figure(page)).toHaveText(
    'Spent in August 2025€2,000Not enough history to compare with August 2024',
  );
  await expect(rows(page).first()).toHaveText('Housing and utilities60%€1,200');

  await unit.getByRole('radio', {name: 'Year'}).click();
  await expect(page).toHaveURL('/insights?period=2025&compare=lastYear');
  await expect(compareWith(page)).toHaveText('Usual year');
  await page.getByRole('button', {name: 'Next year'}).click();
  await expect(page).toHaveURL('/insights?period=2026&compare=lastYear');
  // Only 2025 is whole, and one year is not a usual one.
  await expect(figure(page)).toHaveText(
    'Spent in 2026, up to 5 Nov€22,700Not enough history to compare with usual',
  );
  await compareWith(page).click();
  await expect(page.getByRole('option')).toHaveText(['Usual year', 'Previous year']);
  await page.getByRole('option', {name: 'Previous year'}).click();
  await expect(figure(page)).toHaveText(
    'Spent in 2026, up to 5 Nov€22,700€1,500 more than 2025 by 5 Nov',
  );
  await rows(page).filter({hasText: 'Travel'}).getByRole('link').click();
  await expect(page).toHaveURL('/insights/categories/TRAVEL?period=2026&compare=previous');
  // One €1,500 flight over ten complete months.
  await expect(page.getByTestId('category-figure')).toHaveText([
    'Spent€1,500',
    'Average month€150',
  ]);
  await page.goBack();

  await unit.getByRole('radio', {name: 'Month'}).click();
  await expect(page).toHaveURL('/insights?compare=previous');
  await expect(figure(page)).toContainText('Spent in November 2026');
});

test('a period outside the data says which days the data covers', async ({page}) => {
  await mockSyntheticHome(page);
  await page.goto('/insights?period=2024-11');
  await expect(page.getByRole('region', {name: 'No data for November 2024'})).toContainText(
    'Your data starts on 1 December 2024.',
  );
  await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();
  await expect(categories(page)).toHaveCount(0);
  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(figure(page)).toContainText('Spent in December 2024');
  await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();

  await page.route('**/bank-transactions/period-spending?**', (route) =>
    fulfillJson(route, {
      ...homeHistory().periodSpendingOf('month', '2026-11-01', '2026-11-05'),
      through: null,
      lastCoveredDay: '2026-10-28',
      comparisons: {usual: null, previous: null, lastYear: null},
      total: {spending: '0.00', usual: null, previous: null, lastYear: null},
      categories: [],
    } satisfies PeriodSpending),
  );
  await page.goto('/insights');
  await expect(page.getByRole('region', {name: 'No data for November 2026 yet'})).toContainText(
    'Your data runs to 28 October 2026.',
  );
});

for (const {address, shows} of [
  {address: '?period=month', shows: 'November 2026'},
  {address: '?period=6m', shows: 'November 2026'},
  {address: '?period=12m&view=table', shows: 'November 2026'},
  {address: '?period=all&merchants=all', shows: 'November 2026'},
  {address: '?period=2027-02', shows: 'November 2026'},
  {address: '?period=2025', shows: '2025'},
])
  test(`the address ${address} opens ${shows}`, async ({page}) => {
    await mockSyntheticHome(page);
    await page.goto(`/insights${address}`);
    await expect(figure(page)).toContainText(`Spent in ${shows}`);
    await expect(rows(page).first()).toContainText('Housing and utilities');
  });

for (const {width, by, count} of [
  {width: 1440, by: 'category', count: 7},
  {width: 390, by: 'category', count: 7},
  {width: 1440, by: 'merchant', count: 10},
  {width: 390, by: 'merchant', count: 10},
])
  test(`at ${width}px the headings stand where they were while the next visit by ${by} loads, and each figure waits for its own answer`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockSyntheticHome(page);
    await page.route('**/merchants/ranking?**', (route) =>
      fulfillJson(route, rankingPage(SHOPS, new URL(route.request().url()).searchParams)),
    );
    const grouped = page.getByRole('region', {name: `By ${by}`});
    const list = grouped.getByRole('listitem');
    await page.goto(`/insights?period=2026-03&by=${by}`);
    await expect(list).toHaveCount(count);
    const section = async () => {
      const [heading, box] = await Promise.all([
        boxOf(grouped.getByRole('heading')),
        boxOf(grouped),
      ]);
      return {top: heading.y, height: box.height};
    };
    const loaded = await section();

    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    for (const read of ['**/bank-transactions/period-spending?**', '**/merchants/ranking?**'])
      await page.route(read, async (route) => {
        await held;
        await route.fallback();
      });
    try {
      await page.reload();
      await expect(figure(page)).toHaveAttribute('aria-busy', 'true');
      await expect(figure(page)).toHaveText('Spent in March 2026');
      expect(await section()).toEqual(loaded);
    } finally {
      release();
    }
    await expect(list).toHaveCount(count);
    expect(await section()).toEqual(loaded);
  });

test('spending that fails to load leaves the controls, and Try again fills it in', async ({
  page,
}) => {
  await mockSyntheticHome(page);
  let failing = true;
  await page.route('**/bank-transactions/period-spending?**', (route) =>
    failing ? fulfillJson(route, {message: 'Too Many Requests'}, 429) : route.fallback(),
  );
  await page.goto('/insights?period=2026-10');
  await expect(page.getByRole('alert')).toContainText("Couldn't load your spending");
  await expect(page.getByRole('button', {name: 'Next month'})).toBeEnabled();
  failing = false;
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(figure(page)).toContainText('€2,000');
});

test('grouping by merchant stays in the address, lists every merchant in place and opens one beside the list', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  const asked: string[] = [];
  let failing = true;
  await page.route('**/merchants/ranking?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const offset = params.get('offset') ?? '0';
    asked.push(`${params.get('period')} from ${offset}`);
    return failing && offset !== '0'
      ? fulfillJson(route, {message: 'Too Many Requests'}, 429)
      : fulfillJson(route, rankingPage(SHOPS, params));
  });
  await page.goto('/insights?period=2026-10');
  await expect(page.getByRole('radiogroup', {name: 'Group by'}).getByRole('radio')).toHaveText([
    'Category',
    'Merchant',
  ]);
  await groupBy(page, 'Merchant').click();
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');

  // Ten from €400 down to €220 and 204 of €1 come to €3,304.
  const list = merchants(page).getByRole('listitem');
  await expect(list).toHaveCount(10);
  await expect(list.nth(0)).toHaveText('Example Shop 112%€400+€100');
  await expect(list.nth(1)).toHaveText('Example Shop 212%€380New');
  await expect(list.nth(2)).toHaveText('Example Shop 311%€360');
  const slices = merchants(page).getByRole('group', {name: 'Share by merchant'});
  await expect(slices.getByRole('link')).toHaveCount(7);
  await expect(slices.getByRole('img')).toHaveAccessibleName('207 other merchants, €924, 28%');
  await expect(page.getByTestId('donut-centre')).toHaveText('Biggest changeExample Shop 2+€380');

  await pickComparison(page, 'Previous month');
  await expect(list.nth(0)).toHaveText('Example Shop 112%€400−€100');
  await pickComparison(page, 'Usual month');
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');

  const all = merchants(page).getByRole('button', {name: 'All 214 merchants'});
  const before = await Promise.all([boxOf(list.nth(0)), boxOf(list.nth(9))]);
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(merchants(page).getByRole('alert')).toContainText(
    "Couldn't load the other merchants",
  );
  await expect(list).toHaveCount(10);
  failing = false;
  await merchants(page).getByRole('button', {name: 'Try again'}).click();
  await expect(list).toHaveCount(214);
  await expect(list.last()).toContainText('Example Shop 214<1%€1');
  await expect(list.nth(10).getByRole('link')).toBeFocused();
  expect(await Promise.all([boxOf(list.nth(0)), boxOf(list.nth(9))])).toEqual(before);
  expect(new Set(asked)).toEqual(
    new Set(['2026-10-01 from 0', '2026-10-01 from 10', '2026-10-01 from 210']),
  );
  await expect(all).toHaveCount(0);
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');

  await page.route(`**/merchants/${SHOPS[1].id}**`, (route) =>
    fulfillJson(route, {message: 'Too Many Requests'}, 429),
  );
  await list.nth(1).getByRole('link').click();
  await expect(page).toHaveURL(`/insights?period=2026-10&by=merchant&merchant=${SHOPS[1].id}`);
  const details = page.getByRole('complementary', {name: 'Merchant'});
  await expect(details).toBeVisible();
  await expect(list.nth(1).getByRole('link')).toHaveAttribute('aria-current', 'page');
  await expect(list).toHaveCount(214);
  await details.getByRole('button', {name: 'Close'}).click();
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');
  await expect(details).toHaveCount(0);

  await groupBy(page, 'Category').click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  await expect(rows(page).first()).toContainText('Housing and utilities');
  await page.goBack();
  await expect(list.first()).toContainText('Example Shop 1');
});

for (const theme of ['light', 'dark'] as const)
  test(`in ${theme}, brand logos give each merchant's slice its logo's hue at one lightness, and category logos one neutral shade`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    await storeTheme(page, theme);
    await mockSyntheticHome(page);
    await page.route('**/merchant-logos/**', (route) => route.fulfill({status: 404}));
    // Two reds, a light yellow, a dark blue, a pale brown, and a logo without enough colour.
    const colors = ['#cc3322', '#dd2c20', '#ffdd00', '#102a83', '#a08a78', null];
    const shops = SHOPS.slice(0, 9).map((shop, index) => ({
      ...shop,
      logoUrl: index < colors.length ? `/merchant-logos/${shop.id}/v1` : null,
      logoColor: colors[index] ?? null,
    }));
    await page.route('**/merchants/ranking?**', (route) =>
      fulfillJson(route, rankingPage(shops, new URL(route.request().url()).searchParams)),
    );
    const slices = merchants(page).getByRole('group', {name: 'Share by merchant'});
    const strokes = async () => {
      await expect(slices.getByRole('link')).toHaveCount(7);
      return slices
        .locator('a circle, g circle')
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
    const lightness = theme === 'light' ? 0.56 : 0.765;
    expect(oklch.map((color) => color.lightness)).toEqual(Array(5).fill(lightness));
    // The logos' own OKLCH hues; only the brown is below the cap on chroma.
    for (const [index, hue] of [30, 29, 98, 266, 61].entries())
      expect(Math.abs(oklch[index].hue - hue), colors[index]!).toBeLessThan(3);
    expect(oklch.slice(0, 4).map(({chroma}) => chroma)).toEqual(Array(4).fill(0.13));
    expect(oklch[4].chroma).toBeLessThan(0.05);
    expect(branded.slice(5)).toEqual([neutral, neutral, rest]);

    // Two merchants of nearly one colour are still named, by the centre and by their rows.
    await slices.getByRole('link').nth(1).focus();
    await expect(page.getByTestId('donut-centre')).toContainText('Example Shop 2');
    await expect(merchants(page).getByRole('listitem').nth(1)).toContainText('Example Shop 2');
  });

test('grouping by tag lists each tag with its change and opens its transactions in the period', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  await mockJson(page, '**/tags', [TRIP]);
  await page.route('**/tags/spending?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      interval: 'month',
      start: '2026-11-01',
      end: '2026-11-30',
      through: '2026-11-05',
      tags:
        params.get('period') === '2026-11-01'
          ? [
              {
                ...{id: TRIP.id, name: TRIP.name, color: TRIP.color},
                isNew: false,
                spending: '240.00',
                usual: '90.00',
                previous: null,
                lastYear: null,
              },
            ]
          : [],
    } satisfies TagSpending);
  });
  await page.goto('/insights');
  await groupBy(page, 'Tag').click();
  await expect(page).toHaveURL('/insights?by=tag');
  await expect(tagged(page).getByRole('listitem')).toHaveText(['Lisbon trip€240+€150']);
  await expect(tagged(page).getByRole('group', {name: /^Share/})).toHaveCount(0);

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(tagged(page)).toContainText('No tagged spending in this period.');
  await page.goBack();

  const listed = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname.endsWith('/bank-transactions') &&
      new URL(request.url()).searchParams.has('filter[tagIds][]'),
  );
  await tagged(page).getByRole('link').click();
  const filter = new URL((await listed).url()).searchParams;
  expect(filter.getAll('filter[tagIds][]')).toEqual([TRIP.id]);
  expect(filter.get('filter[date][from]')).toBe('2026-11-01');
  expect(filter.get('filter[date][to]')).toBe('2026-11-05');
});

test('an address that groups by tag opens categories for an owner without tags', async ({page}) => {
  await mockSyntheticHome(page);
  await page.goto('/insights?by=tag');
  await expect(rows(page).first()).toContainText('Housing and utilities');
  await expect(groupBy(page, 'Category')).toBeChecked();
  await expect(groupBy(page, 'Tag')).toHaveCount(0);
});

for (const {by, read, section} of [
  {by: 'merchant', read: '**/merchants/ranking?**', section: merchants},
  {by: 'tag', read: '**/tags/spending?**', section: tagged},
])
  test(`spending by ${by} that fails to load says so and loads again on request`, async ({
    page,
  }) => {
    await mockSyntheticHome(page);
    await mockJson(page, '**/tags', [TRIP]);
    let failing = true;
    await page.route(read, (route) =>
      failing ? fulfillJson(route, {message: 'Too Many Requests'}, 429) : route.fallback(),
    );
    await page.goto(`/insights?period=2026-10&by=${by}`);
    await expect(section(page).getByRole('alert')).toContainText(`Couldn't load your ${by}s`);
    failing = false;
    await section(page).getByRole('button', {name: 'Try again'}).click();
    await expect(section(page).getByRole('alert')).toHaveCount(0);
    await expect(section(page)).toContainText(
      by === 'merchant' ? 'Example Landlord' : 'No tagged spending in this period.',
    );
  });
