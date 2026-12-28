import type {Page} from '@playwright/test';

import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {expectLoaded, setTextSize} from '../../utils/layout';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {categorySpent, openReport} from '../../utils/trends';

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

const TOTAL = /\/bank-transactions\/spending-pace\?/;
const DATES = /\/bank-connections(\/coverage\?.*)?$/;
const REST = /\/bank-transactions\/(?!spending-pace)/;

async function arriveAfter(page: Page, url: RegExp, letGo: () => void) {
  const answered = page.waitForResponse(url);
  letGo();
  await (await answered).finished();
  await nextFrames(page);
}

for (const {width, text} of [
  {width: 320, text: '150%'},
  {width: 390, text: '100%'},
  {width: 1000, text: '150%'},
  {width: 1440, text: '100%'},
])
  for (const {last, order} of [
    {last: 'the total', order: [REST, DATES, TOTAL]},
    {last: 'the dates of the data', order: [REST, TOTAL, DATES]},
  ])
    test(`at ${width}px and ${text} text, answers that take longer than the notes are waited for move nothing in Trends when ${last} comes last`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(40_000);
      await page.setViewportSize({width, height: 1000});
      await bankData({
        statementFiles: true,
        accounts: [
          {
            alias: 'Example Old Card',
            transactionsFetchedThrough: '2026-08-31',
            importedAt: '2026-08-31T09:00:00.000Z',
            transactions: [paid('2026-08-31', '-10.00', 'Example Cinema', 'ENTERTAINMENT')],
          },
        ],
      });
      await openReport(page, bankData, 'compare=previous');
      await setTextSize(page, text);
      await page.addInitScript(() => localStorage.clear());
      await recordPlaces(page, {outsideRegions: true});
      await page.clock.install({time: HOME_NOW});
      const everyTransaction = page.getByRole('link', {name: /^Every transaction/});
      const reports = ['', '&interval=year&period=2026-01-01'].flatMap((span) =>
        ['', '&view=income', '&view=left-over', '&view=balance'].map((view) => ({
          address: `/trends?compare=previous${span}${view}`,
          shown: everyTransaction,
        })),
      );
      const category = {
        address: '/trends/categories/GROCERIES',
        shown: categorySpent(page).amount,
      };
      for (const {address, shown} of [...reports, category]) {
        const answers = await Promise.all(
          order.map(async (url) => ({url, release: await holdRequests(page, url)})),
        );
        try {
          await page.goto(address);
          await expect.poll(() => answers.every(({release}) => release.held.length > 0)).toBe(true);
          await page.clock.runFor(2_500);
          for (const {url, release} of answers) await arriveAfter(page, url, release);
        } finally {
          for (const {release} of answers) release();
        }
        await expect(shown).toBeVisible();
        await expectLoaded(page.getByRole('main'));
        expect.soft(await movedPlaces(page), address).toEqual([]);
      }
    });
