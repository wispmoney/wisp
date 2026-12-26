import type {Page} from '@playwright/test';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {expect, test} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {
  allRecurring,
  calendarDay,
  costOf,
  detail,
  doneThisMonth,
  leftThisMonth,
  row,
  section,
  showAllRecurring,
} from '../../utils/upcoming';

const AS_OF = '2026-10-15';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

test('lists the quarterly and yearly bills due within a year under Later, soonest first', async ({
  page,
  bankData,
}) => {
  await bankData(
    fetchedThrough(AS_OF, [
      ...payments('Example Insurance', 'INSURANCE', [
        ['2025-03-10', '-120.00'],
        ['2026-03-10', '-120.00'],
      ]),
      ...payments(
        'Example Water',
        'HOUSING_AND_UTILITIES',
        onDay(['2026-03', '2026-06', '2026-09'], 1).map((date) => [date, '-30.00']),
      ),
      ...payments('Example Licence', 'TAXES_AND_GOVERNMENT', [
        ['2025-10-02', '-120.00'],
        ['2026-10-02', '-120.00'],
      ]),
      ...payments(
        'Example Tax',
        'TAXES_AND_GOVERNMENT',
        onDay(['2026-01', '2026-04', '2026-07'], 12).map((date) => [date, '-30.00']),
      ),
      ...payments(
        'Example Gym',
        'HEALTH',
        onDay(['2026-07', '2026-08', '2026-09'], 20).map((date) => [date, '-30.00']),
      ),
    ]),
  );
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await page.getByRole('button', {name: 'Later', exact: true}).click();

  const listed = (name: string) => section(page, name).getByRole('listitem');
  await expect(listed('December')).toHaveText(
    /^Example WaterQuarterly · 1 Dec€30\.00€10\.00 a month$/,
  );
  await expect(listed('March 2027')).toHaveText(
    /^Example InsuranceYearly · 10 Mar.*€120\.00€10\.00 a month$/,
  );
  await listed('December').getByRole('button').click();
  await expect(detail(page)).toContainText('Example Water');
});

test('shows a payment with no converted amount at its own price and leaves it out of the figures', async ({
  page,
  bankData,
}) => {
  const usd = {currency: 'USD'};
  await bankData(
    fetchedThrough(AS_OF, [
      ...payments(
        'Example Streaming',
        'ENTERTAINMENT',
        onDay(['2026-08', '2026-09', '2026-10'], 3).map((date) => [date, '-30.00']),
      ),
      ...payments(
        'Example App Store',
        'SERVICES',
        onDay(['2026-07', '2026-08', '2026-09'], 27).map((date) => [date, '-9.99']),
        usd,
      ),
      ...payments(
        'Example Hosting',
        'SERVICES',
        onDay(['2026-07', '2026-08', '2026-09'], 10).map((date) => [date, '-5.00']),
        usd,
      ),
      ...payments(
        'Example Cloud',
        'SERVICES',
        [
          ['2026-06-08', '-45.00'],
          ['2026-07-08', '-70.00'],
          ['2026-08-08', '-40.00'],
          ['2026-09-08', '-65.00'],
          ['2026-10-08', '-90.00'],
        ],
        usd,
      ),
      ...payments(
        'Example Employer',
        'INCOME',
        onDay(['2026-08', '2026-09', '2026-10'], 1).map((date) => [date, '3000.00']),
        usd,
      ),
      ...payments(
        'Example Rentals',
        'INCOME',
        onDay(['2026-07', '2026-08', '2026-09'], 20).map((date) => [date, '100.00']),
      ),
    ]),
  );
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await expect(leftThisMonth(page)).toHaveText('Left to pay in October€0.00');
  await expect(doneThisMonth(page)).toHaveText('Paid in October€30.00');
  await expect(
    page.getByText('3 more are left out of the figures until their payments are converted.'),
  ).toBeVisible();
  await expect(calendarDay(page, '2026-10-27')).toHaveAccessibleName(/\$9\.99, 1 not counted yet$/);
  await expect(row(section(page, 'Tuesday 27 October'), 'Example App Store')).toContainText(
    '$9.99',
  );
  await expect(row(section(page, 'Tuesday 27 October'), 'Example App Store')).not.toContainText(
    '€',
  );
  await expect(row(section(page, 'Tuesday 27 October'), 'Example App Store')).toContainText(
    'Not counted yet',
  );
  await expect(row(section(page, 'Late'), 'Example Hosting')).toContainText('$5.00');
  await page.getByRole('button', {name: /^Paid in October/}).click();
  await expect(row(page, 'Example Cloud').filter({hasText: 'Paid 8 Oct'})).toContainText('$90.00');
  await showAllRecurring(page);
  await expect(section(page, 'Entertainment')).toContainText('€30.00 a month');
  await expect(costOf(page)).toContainText('4 more are left out of the figures');
});

for (const width of [1280, 390]) {
  test(`lists last month's late payment under Late and this month's paid early under Paid at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await bankData(
      fetchedThrough('2026-10-02', [
        ...payments('Example Rentals', 'HOUSING_AND_UTILITIES', [
          ...onDay(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'], 1).map(
            (date): [string, string] => [date, '-650.00'],
          ),
          ['2026-09-29', '-650.00'],
        ]),
        ...payments(
          'Example Phone',
          'SERVICES',
          onDay(['2026-05', '2026-06', '2026-07', '2026-08'], 28).map((date) => [date, '-30.00']),
        ),
      ]),
    );
    await page.setViewportSize({width, height: 844});
    await page.clock.setFixedTime(new Date('2026-10-02T10:00:00Z'));
    await page.goto('/upcoming');

    await expect(leftThisMonth(page)).toHaveText('Left to pay in October€60.00');
    await expect(doneThisMonth(page)).toHaveText('Paid in October€650.00');
    await expect(calendarDay(page, '2026-09-28')).toHaveAccessibleName(/late$/);
    await expect(row(section(page, 'Late'), 'Example Phone')).toContainText(
      'Expected 28 Sep · 4 days late',
    );
    await expect(row(section(page, 'Wednesday 28 October'), 'Example Phone')).toBeVisible();
    await page.getByRole('button', {name: /^Paid in October/}).click();
    await expect(row(page, 'Example Rentals').filter({hasText: 'Paid 29 Sep'})).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
}

for (const {when, crossMidnight} of [
  {when: 'after midnight', crossMidnight: (page: Page) => skipClock(page, 15_000)},
  {
    when: 'when waking next day',
    crossMidnight: async (page: Page) => {
      await page.clock.setSystemTime(new Date('2026-06-18T22:00:05Z'));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    },
  },
]) {
  test(`refreshes the local date and stops counting an ended payment ${when}`, async ({
    page,
    bankData,
  }) => {
    await bankData(
      fetchedThrough(
        '2026-06-19',
        payments(
          'Example Gym',
          'HEALTH',
          onDay(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'], 13).map((date) => [
            date,
            '-30.00',
          ]),
        ),
      ),
    );
    await page.clock.install({time: new Date('2026-06-18T21:59:50Z')});
    const dates: string[] = [];
    page.on('request', (request) =>
      dates.push(...new URL(request.url()).searchParams.getAll('asOf')),
    );
    const lastAsOf = () => dates[dates.length - 1];
    await page.goto('/upcoming');
    await expect(row(section(page, 'Late'), 'Example Gym')).toContainText(
      'Expected 13 Jun · 5 days late',
    );
    await expect(leftThisMonth(page)).toHaveText('Left to pay in June€30.00');

    await crossMidnight(page);
    await expect.poll(lastAsOf).toBe('2026-06-19');
    await expect(section(page, 'Late')).toBeHidden();
    await expect(leftThisMonth(page)).toHaveText('Left to pay in June€0.00');
    await expect(page.getByText('No bills due in the next 30 days')).toBeVisible();
    await showAllRecurring(page);
    await page.getByRole('button', {name: '1 ended'}).click();
    await expect(row(allRecurring(page), 'Example Gym')).toContainText('last paid 13 May');
  });
}

test('says so when nothing recurring is found and when loading fails', async ({page, bankData}) => {
  await bankData(
    fetchedThrough(AS_OF, payments('Example Shop', 'SHOPPING', [['2026-10-01', '-12.00']])),
  );
  await page.setViewportSize({width: 390, height: 844});
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await expect(page.getByText('No recurring payments found yet')).toBeVisible();
  await expect(
    page.getByText('A yearly payment of the same amount counts after two', {exact: false}),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await rateLimited(page, '**/recurring-series?**', {
    body: {statusCode: 429, message: 'ThrottlerException: Too Many Requests'},
  });
  await page.reload();
  await expect(page.getByText("Couldn't load recurring payments")).toBeVisible();
  await page.unroute('**/recurring-series?**');
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByText('No recurring payments found yet')).toBeVisible();
});
