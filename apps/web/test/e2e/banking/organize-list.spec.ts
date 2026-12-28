import type {Locator} from '@playwright/test';
import {TAG_COLORS, type TestBankDataRequest} from '@wisp/contracts';

import {paid} from '../../data/home-bank-data.data';
import {
  expect,
  organizeSheet,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
  transactionsMenu,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {animationsSettled, boxOf, placeSettled, scrollPlace} from '../../utils/layout';
import {filterChip} from '../../utils/transaction-filters';

test.use({serviceWorkers: 'block'});

const LAST_DAY_OF_NEXT_YEAR = `${new Date().getFullYear() + 1}-12-31`;
const TRIP = [{name: 'Example trip', color: 'teal' as const}];

const someOfEach = (): TestBankDataRequest => ({
  accounts: [
    {
      name: 'Everyday account',
      iban: 'NL91ABNA0417164300',
      transactions: [
        {...paid('2024-02-03', '-20.00', 'Example Market', 'GROCERIES'), tags: TRIP},
        paid('2025-05-04', '-21.00', 'Example Market', 'GROCERIES'),
        paid('2026-10-05', '-22.00', 'Example Market', 'GROCERIES'),
        {...paid(LAST_DAY_OF_NEXT_YEAR, '-25.00', 'Example Market', 'GROCERIES'), tags: TRIP},
        {...paid('2026-10-06', '-23.00', 'Example Store', 'SHOPPING'), tags: TRIP},
        paid('2026-10-07', '2400.00', 'Example Employer', 'INCOME'),
        paid('2026-10-08', '-24.00', 'Example Unknown', 'NEEDS_REVIEW'),
      ],
    },
    {
      name: 'Old account',
      iban: 'DE89370400440532013000',
      hidden: true,
      transactions: [
        {...paid('2026-10-05', '-30.00', 'Example Corner Shop', 'GROCERIES'), tags: TRIP},
        paid('2026-10-06', '-31.00', 'Example Stall', 'NEEDS_REVIEW'),
      ],
    },
  ],
});

const manyTags = Array.from({length: 24}, (_, index) => ({
  name: `Tag ${String(index + 1).padStart(2, '0')}`,
  color: TAG_COLORS[index % TAG_COLORS.length],
}));

test('Tags starts with New tag, and pressing a tag filters by it while the dots beside it open Edit tag, a hidden account and a later date counted too', async ({
  page,
  bankData,
}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await expect(sheet.firstRow).toHaveText('New tag');
  const row = sheet.row('Example trip');
  await expect(row).toHaveAccessibleName('Example trip 4 transactions');
  await expect(row.locator('[data-tag-label]')).toHaveText('Example trip');
  await expectAccessible(page);

  await animationsSettled(sheet.root);
  const [tag, dots] = [await boxOf(row), await boxOf(sheet.edit('Example trip'))];
  expect(dots.x).toBeCloseTo(tag.x + tag.width, 1);
  expect(dots).toMatchObject({y: tag.y, height: tag.height});
  await page.mouse.click(dots.x + 1, dots.y + dots.height / 2);
  await expect(sheet.step('Edit tag')).toBeVisible();
  await sheet.back.click();
  await expect(sheet.edit('Example trip')).toBeFocused();
  await animationsSettled(sheet.root);

  await page.mouse.click(dots.x - 1, dots.y + dots.height / 2);
  await expect(sheet.root).toHaveCount(0);
  await expect(filterChip(page, 'Example trip')).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(4);
});

for (const viewport of [
  {width: 390, height: 844},
  {width: 1280, height: 720},
])
  test(`at ${viewport.width}px, Back from a tag returns to its row at the same place, and closing returns to the filters from before`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          transactions: [
            {...paid('2026-10-05', '-22.00', 'Example Market', 'GROCERIES'), tags: manyTags},
            paid('2026-10-06', '-23.00', 'Example Store', 'SHOPPING'),
          ],
        },
      ],
    });
    await page.setViewportSize(viewport);
    await page.goto('/transactions?search=Example');
    const sheet = organizeSheet(page);
    await sheet.openTags();
    const tag = sheet.row('Tag 23');
    await expect(tag).toHaveAccessibleName('Tag 23 1 transaction');
    await animationsSettled(sheet.root);
    await sheet.rows.first().hover();
    await page.mouse.wheel(0, 9000);
    await expect(sheet.rows.last()).toBeInViewport({ratio: 1});
    await placeSettled(tag);
    const {scrolled} = await scrollPlace(tag);
    expect(scrolled).toBeGreaterThan(0);
    await tag.click();
    await expect(page).toHaveURL(/\/transactions\?tagIds=/);
    await expect(transactionList(page).rows).toHaveCount(1);

    await page.goBack();
    await expect(tag).toBeFocused();
    await expect.poll(async () => (await scrollPlace(tag)).scrolled).toBe(scrolled);
    await sheet.close.click();
    await expect(sheet.root).toHaveCount(0);
    await expect(page).toHaveURL(/\/transactions\?search=Example$/);
    await expect(transactionList(page).more).toBeFocused();
    await page.goForward();
    await expect(sheet.step('Tags')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/transactions\?search=Example$/);
  });

for (const {width, by, choose} of [
  {width: 390, by: 'a press', choose: (item: Locator) => item.click()},
  {width: 1280, by: 'a key', choose: (item: Locator) => item.press('Enter')},
])
  test(`at ${width}px, a sheet opened from the More menu by ${by} keeps the focus once the menu is gone`, async ({
    page,
    bankData,
  }) => {
    await bankData(someOfEach());
    await page.setViewportSize({width, height: 844});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await page.goto('/transactions');
    const sheet = organizeSheet(page);
    const menu = transactionsMenu(page);
    await menu.open();
    await choose(menu.tags);
    await expect(sheet.step('Tags')).toBeVisible();
    await expect(page.locator('[data-layer]')).toHaveCount(1);
    await animationsSettled(sheet.root);
    await page.keyboard.press('Tab');
    await expect(sheet.root.locator(':focus')).toHaveCount(1);
    await sheet.close.click();
    await expect(sheet.root).toHaveCount(0);
    await expect(transactionList(page).more).toBeFocused();
  });

test('the count of a tag follows a transaction that gets it', async ({page, bankData}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await expect(sheet.row('Example trip')).toHaveAccessibleName('Example trip 4 transactions');
  await sheet.close.click();
  await expect(sheet.root).toHaveCount(0);

  await transactionRow(page, 'Example Employer').open.click();
  const details = transactionDetails(page);
  await details.tags.click();
  await details.option('Example trip').click();
  await details.button('Save tags').click();
  await expect(details.heading('Transaction')).toBeVisible();
  await details.close.click();
  await sheet.openTags();
  await expect(sheet.row('Example trip')).toHaveAccessibleName('Example trip 5 transactions');
});

test('offline, the tags stay and a change says why it is off', async ({page, bankData}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await expect(sheet.row('Example trip')).toBeVisible();
  await page.context().setOffline(true);
  await expect(sheet.row('Example trip')).toBeVisible();
  await sheet.edit('Example trip').click();
  await expect(sheet.step('Edit tag')).toBeVisible();
  await expect(sheet.commit).toBeDisabled();
  await expect(sheet.commit).toHaveAccessibleName(/^Offline\s· Connect to save$/);
});
