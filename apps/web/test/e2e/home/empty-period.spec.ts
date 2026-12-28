import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {boxOf, expectLoaded} from '../../utils/layout';

test.use({timezoneId: 'Europe/Amsterdam'});

for (const width of [390, 1440])
  test(`at ${width}px, a period before, between and after the data says so once, leads to the nearest one with data, and moves nothing above the chart`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      syncedAt: '2026-10-28T11:00:00.000Z',
      accounts: [
        {
          transactionsFetchedThrough: '2026-06-30',
          transactions: [
            paid('2026-04-01', '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
            paid('2026-06-02', '-40.00', 'Example Market', 'GROCERIES'),
          ],
        },
        {
          transactionsFetchedThrough: '2026-10-28',
          transactions: [
            paid('2026-10-02', '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
            paid('2026-10-05', '-40.00', 'Example Market', 'GROCERIES'),
          ],
        },
      ],
    });
    await page.clock.setFixedTime(HOME_NOW);
    await page.setViewportSize({width, height: 900});
    const main = page.getByRole('main');
    const {spending, latest, figure, nextPeriod, periodButton, previousPeriod, section} =
      home(page);
    const room = spending.getByTestId('chart-room');
    const chartTop = async () => (await boxOf(room)).y;
    const step = (name: string) => spending.getByRole('link', {name, exact: true});

    await page.goto('/?period=2026-10-01');
    await expect(figure).toHaveText('€940.00');
    await expectLoaded(main);
    const chart = await boxOf(room);
    await nextPeriod.click();
    await expect(spending).toContainText('No data yetYour data ends on 28 October 2026.');
    await expect(section('By category')).toHaveCount(0);
    await expect(latest).toHaveCount(0);
    await expect(spending.getByRole('link', {name: /Income|Left over/})).toHaveCount(0);
    await expect.poll(chartTop).toBeCloseTo(chart.y, 0);
    expect((await boxOf(room)).height).toBeCloseTo(chart.height, 0);
    await step('Show October 2026').click();
    await expect(figure).toHaveText('€940.00');
    await expect.poll(chartTop).toBeCloseTo(chart.y, 0);
    await expect(section('By category')).toBeVisible();

    await page.goto('/?period=2026-08-01');
    await expect(spending).toContainText(
      'These days are missingYour bank or files gave Wisp no data for them.',
    );
    await expect(previousPeriod).toBeEnabled();

    await page.goto('/?period=2025-06-01');
    await expect(spending).toContainText('No data this far backYour data starts on 1 April 2026.');
    await expect(previousPeriod).toBeDisabled();
    await step('Show April 2026').click();
    await expect(periodButton).toHaveAccessibleName(/^Period, Apr(il)? 2026$/);
  });
