import type {Page} from '@playwright/test';

import {homeBankData, paid} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {boxOf} from '../../utils/layout';

const NOV_12 = new Date('2026-11-12T12:00:00.000Z');
const SYNCED = '2026-11-12T11:00:00.000Z';

const reading = (page: Page) =>
  home(page).monthBand.getByText(/^\d{1,2} Nov€[\d,]+ (spent€[\d,]+ usual|usual)/);

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 1000}});

test('without a usual month the line ends with the data, and breaks only at missing days before that', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: SYNCED,
    accounts: [
      {
        syncCoveredFrom: '2026-11-05',
        syncCoveredThrough: '2026-11-08',
        transactionsFetchedThrough: '2026-11-08',
        transactions: [
          paid('2026-11-01', '-10.00', 'Example Shop', 'SHOPPING'),
          paid('2026-11-02', '-10.00', 'Example Shop', 'SHOPPING'),
          paid('2026-11-05', '-10.00', 'Example Cafe', 'EATING_OUT'),
          paid('2026-11-08', '-10.00', 'Example Cafe', 'EATING_OUT'),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(NOV_12);
  await page.goto('/');
  await expect(home(page).pace).toContainText('Up to 8 Nov');
  await expect(home(page).paceLine).toHaveAttribute('aria-valuemax', '8');
  await expect(home(page).monthBand.getByTestId('pace-run')).toHaveCount(2);
  await home(page).pace.focus();
  await page.keyboard.press('Tab');
  await expect(home(page).paceLine).toHaveAttribute('aria-valuetext', '8 Nov, €40 spent');
  for (let day = 8; day > 3; day--) await page.keyboard.press('ArrowLeft');
  await expect(home(page).paceLine).toHaveAttribute(
    'aria-valuetext',
    '3 Nov, No data for this day',
  );
});

test('pointing at the line or moving along it with the keys shows a day and the usual by then', async ({
  page,
  bankData,
}) => {
  await bankData(
    homeBankData({
      through: '2026-11-12',
      november: [
        paid('2026-11-01', '-300.00', 'Example Store', 'SHOPPING'),
        paid('2026-11-03', '-1100.00', 'Example Furniture', 'SHOPPING'),
        paid('2026-11-08', '-50.00', 'Example Cafe', 'EATING_OUT'),
      ],
    }),
  );
  await page.clock.setFixedTime(NOV_12);
  await page.goto('/');
  await expect(
    home(page).pace.getByText('€81 less than usual by 12 Nov', {exact: true}),
  ).toBeVisible();
  const line = home(page).paceLine;
  const {x, y, width} = await boxOf(line);
  const pointAt = (day: number) => page.mouse.move(x + (width * (day - 1)) / 29, y + 20);

  await pointAt(3);
  await expect(reading(page)).toHaveText('3 Nov€1,400 spent€1,361 usual');
  await pointAt(2);
  await expect(reading(page)).toHaveText('2 Nov€300 spent€1,233 usual');
  await pointAt(6);
  await expect(reading(page)).toHaveText('6 Nov€1,400 spent€1,374 usual');
  await pointAt(20);
  await expect(reading(page)).toHaveText('20 Nov€1,687 usual');
  await page.mouse.move(0, 0);
  await expect(reading(page)).toHaveCount(0);

  await expect(line).toHaveAccessibleName('Spending by day in November');
  await home(page).pace.focus();
  await page.keyboard.press('Tab');
  await expect(line).toBeFocused();
  await expect(line).toHaveAttribute('aria-valuetext', '12 Nov, €1,450 spent, €1,531 usual');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(line).toHaveAttribute('aria-valuetext', '10 Nov, €1,450 spent, €1,521 usual');
  await expect(reading(page)).toHaveText('10 Nov€1,450 spent€1,521 usual');
  await page.keyboard.press('End');
  await expect(line).toHaveAttribute('aria-valuenow', '30');
  await page.keyboard.press('Escape');
  await expect(reading(page)).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('tapping the line shows that day until a tap elsewhere', async ({page, bankData}) => {
    await bankData(homeBankData());
    await page.clock.setFixedTime(new Date('2026-11-05T12:00:00.000Z'));
    await page.goto('/');
    const line = await boxOf(home(page).paceLine);
    await page.touchscreen.tap(line.x + (line.width * 14) / 29, line.y + 10);
    await expect(reading(page)).toHaveText(/^15 Nov€[\d,]+ usual$/);
    await page.getByRole('heading', {level: 1}).tap();
    await expect(reading(page)).toHaveCount(0);
  });
});
