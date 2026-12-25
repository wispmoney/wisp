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

async function skipToTheEnd(page: Page) {
  const walk = await openWalk(page, PHONE);
  await pressUntil(walk.skip, walk.merchant(TRANSIT));
  await pressUntil(walk.skip, walk.merchant(EMPLOYER));
  await pressUntil(walk.skip, walk.whereItWent);
  await animationsSettled(walk.root);
  const reopen = (merchant: string) =>
    walk.whereItWent.getByRole('button', {name: new RegExp(merchant)}).click();
  return {walk, reopen, seen: await watchSteps(walk.root)};
}

test('a skipped merchant opened from the end comes from the left, and once it has a category the end comes from the right', async ({
  page,
  bankData,
}) => {
  await bankData(listed([0, MARKET], [1, TRANSIT], [2, EMPLOYER]));
  const {walk, reopen, seen} = await skipToTheEnd(page);
  await reopen(TRANSIT);
  await pressUntil(walk.category('Shopping'), walk.whereItWent);
  await reopen(EMPLOYER);
  await pressUntil(walk.category('Travel'), walk.whereItWent);
  await animationsSettled(walk.root);
  expect(await seen()).toEqual({from: ['left', 'right', 'left', 'right'], most: 1});
});

test('Previous comes from the left also after the end, the first merchant and the end again', async ({
  page,
  bankData,
}) => {
  await bankData(listed([0, MARKET], [1, TRANSIT], [2, EMPLOYER]));
  const {walk, reopen, seen} = await skipToTheEnd(page);
  await reopen(MARKET);
  await pressUntil(walk.next, walk.whereItWent);
  await reopen(EMPLOYER);
  await pressUntil(walk.previous, walk.merchant(TRANSIT));
  await animationsSettled(walk.root);
  expect(await seen()).toEqual({from: ['left', 'right', 'left', 'left'], most: 1});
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
