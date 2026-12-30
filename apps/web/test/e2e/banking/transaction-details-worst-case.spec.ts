import type {Locator} from '@playwright/test';

import {TODAY} from '../../data/test-bank-data.data';
import {
  CAFE,
  PAYROLL_REFERENCE,
  STUDIO,
  UNCONVERTED,
  WORST_ALIAS,
} from '../../data/transaction-worst-case.data';
import {expect, test, transactionDetails, transactionRow} from '../../fixtures';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {openBankDetails} from '../../utils/transaction-details';
import {openWorstDays} from '../../utils/worst-case';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

type Details = ReturnType<typeof transactionDetails>;

const spills = ({root}: Details) =>
  root.evaluate((element) => {
    const {left, right} = element.getBoundingClientRect();
    return [...element.querySelectorAll('*')]
      .filter((node) => !node.closest('.sr-only, svg'))
      .filter((node) => [...node.childNodes].some(({nodeType}) => nodeType === Node.TEXT_NODE))
      .filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.left < left - 1 || box.right > right + 1);
      })
      .map((node) => node.textContent?.slice(0, 40));
  });

async function expectWhole(details: Details) {
  await expectLoaded(details.root);
  await animationsSettled(details.root);
  expect(await brokenAmounts(details.root)).toEqual([]);
  expect(await spills(details)).toEqual([]);
  await expectNoHorizontalOverflow(details.root.page());
}

const besideIcon = (row: Locator) =>
  row.evaluate((element) => {
    const icon = element.querySelector('[aria-hidden]')!.getBoundingClientRect();
    const value = element.lastElementChild!;
    const words = document.createRange();
    const firstText = document.createTreeWalker(value, NodeFilter.SHOW_TEXT).nextNode()!;
    words.selectNodeContents(firstText);
    return {
      before: icon.left - value.firstElementChild!.getBoundingClientRect().left,
      after: words.getClientRects()[0].left - icon.right,
    };
  });

for (const {what, title, amount, category, around, aliases} of [
  {
    what: 'a payment waiting for the AI',
    title: STUDIO,
    amount: '-€12,345,678.90',
    category: 'Waiting until 28 Oct',
    around: 3,
    aliases: 1,
  },
  {
    what: 'a salary being categorized',
    title: PAYROLL_REFERENCE,
    amount: '+€98,765,432.10',
    category: 'Categorizing…',
    around: 3,
    aliases: 0,
  },
  {
    what: 'a payment without its amount in the main currency',
    title: UNCONVERTED,
    amount: '-CHF 12,345,678.90',
    category: 'Choose a category',
    around: 3,
    aliases: 1,
  },
  {
    what: 'a payment without others around it',
    title: CAFE,
    amount: '-SEK 1,234,567.89',
    category: 'Housing and utilities',
    around: 0,
    aliases: 0,
  },
])
  for (const width of [1440, 390, 320])
    test(`at ${width}px, the longest names, amounts and tags of ${what} stay whole in its details, at 150% text too`, async ({
      page,
      bankData,
    }) => {
      await openWorstDays(page, bankData, width, 'light');
      await transactionRow(page, title).open.click();
      const details = transactionDetails(page);
      await expect(details.amount).toHaveText(amount);
      await expect(details.category).toContainText(category);
      await expect(details.aroundRows).toHaveCount(around);
      await expect((await openBankDetails(page)).getByText(WORST_ALIAS)).toHaveCount(aliases);
      await atUsualText(page, () => expectWhole(details));
      await atLargeText(page, () => expectWhole(details));
    });

for (const width of [1440, 390, 320])
  test(`at ${width}px, a suggested category with a long name has a row as high as the others and its icon directly before its first word, at 150% text too`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    const suggested = [
      {category: 'HOUSING_AND_UTILITIES', name: 'Housing and utilities'},
      {category: 'TAXES_AND_GOVERNMENT', name: 'Taxes and government'},
    ] as const;
    const {bankAccounts} = await bankData({
      accounts: [
        {
          transactions: suggested.map(({category}) => ({
            amount: '-10.00',
            bookingDate: '2026-10-14',
            description: 'Example Shop',
            category,
            categorySource: 'AI',
          })),
        },
      ],
    });
    const details = transactionDetails(page);
    const {category, tags, note, inTotals} = details;
    for (const [index, {name}] of suggested.entries()) {
      await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[index]}`);
      await expect(category).toContainText(name);
      await animationsSettled(details.root);
      const rows = await Promise.all([category, tags, note, inTotals].map(boxOf));
      expect(new Set(rows.map(({height}) => height)).size).toBe(1);
      await atUsualText(page, async () =>
        expect((await besideIcon(category)).after).toBeCloseTo(6, 1),
      );
      await atLargeText(page, async () =>
        expect.soft((await besideIcon(category)).after, name).toBeCloseTo(9, 1),
      );
    }
  });

test('the icon of a payment left out of totals takes no more room in its row than its own width', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: [
          {
            amount: '-10.00',
            bookingDate: '2026-10-14',
            description: 'Example Shop',
            category: 'GROCERIES',
            categorySource: 'AI',
            leftOutOfTotals: true,
          },
        ],
      },
    ],
  });
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const {root, inTotals} = transactionDetails(page);
  await expect(inTotals).toContainText('Left out');
  await animationsSettled(root);
  expect(layoutShifts({before: 0, after: 6}, await besideIcon(inTotals))).toEqual([]);
});

test('on a 320 px phone, an exchange between accounts with unbreakable names keeps its other side whole', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 320, height: 800});
  const leg = (amount: string, currency?: string) => ({
    amount,
    currency,
    bookingDate: '2026-10-14',
    description: 'Exchanged to USD',
    exchangeRate: '1.149876543210000000',
    exchangeRateUnitCurrency: 'EUR',
    exchangeRateType: 'SPOT' as const,
  });
  const {bankAccounts} = await bankData({
    bankName: 'ExampleInternationalCooperativeBankNameWithoutAnySpaces',
    accounts: [
      {
        alias: 'ExampleUnbreakableTravelAccountNameWithoutAnySpacesAtAll',
        transactions: [
          {
            ...leg('-12345678.90'),
            note: 'ExampleUnbreakableNoteWithoutAnySpacesAtAllThatGoesOnAndOnAndOnAndOn',
          },
        ],
      },
      {currency: 'USD', transactions: [leg('14196006.33', 'USD')]},
    ],
  });
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.amount).toHaveText('-€12,345,678.90');
  await expect(details.otherSide).toContainText('+$14,196,006.33');
  await expect((await openBankDetails(page)).getByText('1 EUR ≈ 1.1499 USD · SPOT')).toBeVisible();
  await atUsualText(page, () => expectWhole(details));
  await atLargeText(page, () => expectWhole(details));
  await details.otherSide.click();
  await expect(details.amount).toHaveText('+$14,196,006.33');
});
