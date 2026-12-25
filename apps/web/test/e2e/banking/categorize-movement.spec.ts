import type {Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {categorizeWalk, expect, test} from '../../fixtures';
import {animationsSettled} from '../../utils/layout';
import {watchSteps} from '../../utils/steps';
import {pressUntil} from '../../utils/transaction-category';

test.use({timezoneId: 'Europe/Amsterdam'});

const PHONE = {width: 390, height: 844};
const DESKTOP = {width: 1440, height: 900};
const MARKET = 'Example Market';
const TRANSIT = 'City Transit';
const EMPLOYER = 'Example Employer';

const listed = (...rows: [number, string][]): TestBankDataRequest => ({
  accounts: [
    {
      transactions: rows.map(([index, description]) =>
        shopRow(index, `2026-11-0${9 - index}`, {description, category: 'NEEDS_REVIEW'}),
      ),
    },
  ],
});

async function openWalk(page: Page, viewport: {width: number; height: number}) {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize(viewport);
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = categorizeWalk(page);
  await expect(walk.merchant(MARKET)).toBeVisible();
  await animationsSettled(walk.root);
  return walk;
}

test('merchants opened from the end come from the left, and the end and later merchants from the right', async ({
  page,
  bankData,
}) => {
  await bankData(listed([0, MARKET], [1, TRANSIT], [2, EMPLOYER]));
  const walk = await openWalk(page, PHONE);
  const seen = await watchSteps(walk.root);
  const end = walk.whereItWent;
  await walk.category('Shopping').click();
  await pressUntil(walk.skip, walk.merchant(EMPLOYER));
  await pressUntil(walk.skip, end);
  await end.getByRole('button', {name: new RegExp(TRANSIT)}).click();
  await pressUntil(walk.category('Shopping'), end);
  await end.getByRole('button', {name: new RegExp(EMPLOYER)}).click();
  await pressUntil(walk.category('Travel'), end);
  await end.getByRole('button', {name: new RegExp(MARKET)}).click();
  await pressUntil(walk.next, end);
  await end.getByRole('button', {name: new RegExp(EMPLOYER)}).click();
  await pressUntil(walk.previous, walk.merchant(TRANSIT));
  await animationsSettled(walk.root);
  const through = ['right', 'right', 'right'];
  const openedAndEnded = ['left', 'right'];
  const openedAndPrevious = ['left', 'left'];
  expect(await seen()).toEqual({
    from: [through, openedAndEnded, openedAndEnded, openedAndEnded, openedAndPrevious].flat(),
    most: 1,
  });
});

for (const [screen, viewport] of Object.entries({phone: PHONE, desktop: DESKTOP}))
  test(`on a ${screen}, payments that arrive during the walk come in from the right after the last one, and so does the end`, async ({
    page,
    bankData,
  }) => {
    await bankData(listed([0, MARKET], [1, TRANSIT]));
    const walk = await openWalk(page, viewport);
    await bankData(listed([2, EMPLOYER], [3, 'Example Museum']));
    const seen = await watchSteps(walk.root);
    for (const merchant of [TRANSIT, EMPLOYER, 'Example Museum'])
      await pressUntil(walk.skip, walk.merchant(merchant));
    await pressUntil(walk.skip, walk.whereItWent);
    await animationsSettled(walk.root);
    expect(await seen()).toEqual({from: Array(5).fill('right'), most: 1});
  });
