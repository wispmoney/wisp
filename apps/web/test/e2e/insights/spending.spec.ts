import type {Page} from '@playwright/test';
import type {PeriodSpending} from '@wisp/contracts';

import {homeHistory, mockSyntheticHome} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';

// Every response is synthetic: these checks never read or mutate a shared API stack.
test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const figure = (page: Page) => page.getByTestId('spending-figure');
const categories = (page: Page) => page.getByRole('region', {name: 'By category'});
const rows = (page: Page) => categories(page).getByRole('listitem');
const donut = (page: Page) => categories(page).getByRole('group', {name: 'Share by category'});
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

for (const width of [1440, 390])
  test(`at ${width}px the headings stand where they were while the next visit loads, and each figure waits for its own answer`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockSyntheticHome(page);
    await page.goto('/insights?period=2026-03');
    await expect(rows(page)).toHaveCount(7);
    const section = async () => {
      const [heading, list] = await Promise.all([
        boxOf(categories(page).getByRole('heading')),
        boxOf(categories(page)),
      ]);
      return {top: heading.y, height: list.height};
    };
    const loaded = await section();

    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/bank-transactions/period-spending?**', async (route) => {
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
    await expect(rows(page)).toHaveCount(7);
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
