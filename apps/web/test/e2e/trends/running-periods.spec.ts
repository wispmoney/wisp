import {homeBankData} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {boxOf, expectLoaded, layoutShifts} from '../../utils/layout';
import {showTab, viewed} from '../../utils/trends';

test.use({
  serviceWorkers: 'block',
  timezoneId: 'Europe/Amsterdam',
  viewport: {width: 1440, height: 1000},
});

for (const {interval, period, last, known, read, balanceRead, usual} of [
  {
    interval: 'week',
    period: '2026-11-02',
    last: '8 Nov',
    known: '3',
    read: 2 / 6,
    balanceRead: 2 / 6,
    usual: [/^€[\d,]+ by 8 Nov$/],
  },
  {
    interval: 'quarter',
    period: '2026-10-01',
    last: '31 Dec',
    known: '35',
    read: 34 / 91,
    balanceRead: 34 / 91,
    usual: [/^€[\d,]+ by 31 Dec$/],
  },
  {
    interval: 'year',
    period: '2026-01-01',
    last: '31 Dec',
    known: '308',
    read: 307 / 364,
    balanceRead: 10 / 11,
    usual: [],
  },
])
  test(`a running ${interval} has room for its days to come in every view, and only spending with a usual says what it comes to`, async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData({through: '2026-11-04'}));
    await page.clock.setFixedTime(new Date('2026-11-04T12:00:00.000Z'));
    await page.goto(`/trends?interval=${interval}&period=${period}`);
    const chart = page.getByRole('main').getByRole('slider').first();
    const usualByTheEnd = page.locator('[data-chart-compared-end]');
    const lastLabel = chart.getByText(last, {exact: true});
    await expect(chart).toHaveAttribute('aria-valuemax', known);
    await expect(lastLabel).toBeVisible();
    await expect(usualByTheEnd).toHaveText(usual);
    await expectLoaded(page);
    const guideAt = async () => {
      const [plot, guide] = await Promise.all([
        boxOf(chart),
        boxOf(chart.locator('[data-chart-guide]')),
      ]);
      return (guide.x + guide.width / 2 - plot.x) / plot.width;
    };
    expect(await guideAt()).toBeCloseTo(read, 2);
    const axis = await boxOf(lastLabel);
    for (const [view, tab, at] of [
      ['income', 'Income', read],
      ['left-over', 'Left over', read],
      ['balance', 'Balance', balanceRead],
    ] as const) {
      await showTab(page, tab).click();
      await expect(viewed(page, view).amount).toBeVisible();
      await expect(lastLabel).toBeVisible();
      await expectLoaded(page);
      expect(layoutShifts(axis, await boxOf(lastLabel)), view).toEqual([]);
      expect(await guideAt(), view).toBeCloseTo(at, 2);
      await expect(usualByTheEnd).toHaveCount(0);
    }
  });

test('income of a running month names the day its usual runs to', async ({page, bankData}) => {
  await bankData(homeBankData({through: '2026-11-04'}));
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00.000Z'));
  await page.goto('/trends?view=income');
  await expect(viewed(page, 'income').delta).toHaveText(/ usual Usual by 4 Nov €[\d,.]+\s*$/);
  await page.goto('/trends?view=income&period=2026-10-01');
  await expect(viewed(page, 'income').delta).toHaveText(/ usual Usual €[\d,.]+\s*$/);
});
