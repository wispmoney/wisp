import {
  HOME_NOW,
  OCTOBER_NOW,
  homeBankData,
  lateSavingsHome,
  paid,
} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {boxOf, pageScroller} from '../../utils/layout';

const NOV_12 = new Date('2026-11-12T12:00:00.000Z');
const SYNCED = '2026-11-12T11:00:00.000Z';

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 1000}});

test('without a usual month the chart has no usual line, and its line breaks at the days without data', async ({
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
  const {chart} = home(page);
  await expect(home(page).monthButton).toHaveText('1 – 8 Nov');
  await expect(chart).toHaveAttribute('aria-valuemax', '11');
  await expect(home(page).spendingLines).toHaveCount(2);
  await expect(home(page).missingDays).toHaveCount(2);
  await expect(home(page).usualLine).toHaveCount(0);
  await expect(chart).toHaveAttribute('aria-valuetext', '8 November, €40.00 spent');
  await chart.focus();
  for (let day = 8; day > 3; day--) await page.keyboard.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-valuetext', '3 November, no data');
  await expect(home(page).delta).toHaveText('No data for 3 November');
});

test('pressing the chart or moving along it with the keys reads a day and the usual by then', async ({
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
  const {chart, delta, figure, reset, dayPin} = home(page);
  await expect(delta).toHaveText('€81.33 less than usual Usual €1,531.33');
  const {x, y, width, height} = await boxOf(chart);
  const press = (day: number) => page.mouse.click(x + (width * (day - 1)) / 11, y + height / 2);

  for (const [day, spent, compared] of [
    [3, '€1,400.00', '€38.67 more than usual Usual €1,361.33'],
    [2, '€300.00', '€933.00 less than usual Usual €1,233.00'],
    [6, '€1,400.00', '€25.83 more than usual Usual €1,374.17'],
  ] as const) {
    await press(day);
    await expect(dayPin).toHaveText(`${day} Nov`);
    await expect(figure).toHaveText(spent);
    await expect(delta).toHaveText(compared);
  }
  await reset.click();
  await expect(dayPin).toHaveText('12 Nov');

  await chart.focus();
  await expect(chart).toHaveAttribute(
    'aria-valuetext',
    '12 November, €1,450.00 spent, usual €1,531.33',
  );
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-valuenow', '10');
  await expect(delta).toHaveText('€71.17 less than usual Usual €1,521.17');
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuenow', '1');
  await page.keyboard.press('End');
  await expect(chart).toHaveAttribute('aria-valuenow', '12');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(chart).toHaveAttribute('aria-valuenow', '12');
  await expect(reset).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('tapping the chart reads that day until Reset goes back to the latest day', async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    const {chart, reset} = home(page);
    await expect(chart).toHaveAttribute('aria-valuetext', /^5 November/);
    const box = await boxOf(chart);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(chart).toHaveAttribute(
      'aria-valuetext',
      '3 November, €1,200.00 spent, usual €1,361.33',
    );
    await reset.tap();
    await expect(chart).toHaveAttribute('aria-valuetext', /^5 November/);
    await expect(reset).toHaveCount(0);
  });

  test('dragging along the chart reads each day without a request or a history entry, and the page scrolls', async ({
    page,
    bankData,
  }) => {
    for (const bank of lateSavingsHome()) await bankData(bank);
    await page.clock.setFixedTime(OCTOBER_NOW);
    await page.setViewportSize({width: 390, height: 640});
    await page.goto('/');
    const {chart, figure, heldBack} = home(page);
    await heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
    await expect(figure).toHaveText('€1,109.09');

    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    const history = await page.evaluate(() => window.history.length);
    const box = await boxOf(chart);
    const xOf = (day: number) => box.x + (box.width * (day - 1)) / 18;
    const middle = box.y + box.height / 2;
    await page.mouse.move(xOf(1), middle);
    await page.mouse.down();
    await page.mouse.move(xOf(8), middle, {steps: 6});
    await expect(figure).toHaveText('€1,040.10');
    await page.mouse.move(xOf(4), middle, {steps: 4});
    await page.mouse.up();
    await expect(figure).toHaveText('€991.20');
    expect(requests).toEqual([]);
    expect(await page.evaluate(() => window.history.length)).toBe(history);

    await page.mouse.wheel(0, 400);
    await expect
      .poll(() => pageScroller(page).evaluate(({scrollTop}) => scrollTop))
      .toBeGreaterThan(0);
    await expect(chart).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  });
});
