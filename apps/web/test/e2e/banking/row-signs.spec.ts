import type {Locator} from '@playwright/test';
import {TAG_COLORS} from '@wisp/contracts';
import type {BankTransactionsResponse, TestBankTransactionInput} from '@wisp/contracts';

import {
  expect,
  rowParts,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {fulfillJson, worstCaseReply} from '../../utils/api-mocks';
import {atLargeText, atUsualText, expectNoHorizontalOverflow} from '../../utils/layout';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

const LONG_REFERENCE =
  '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/BIC/ABNANL2A/NAME/EXAMPLE-SHOP-BV/REMI/INV-2026-000123456789';

const placesOfSigns = (row: Locator, category: string) =>
  row.evaluate((root, category) => {
    const isShown = (element: Element) => element.getClientRects().length > 0;
    const word = [...root.querySelectorAll('span')].find(
      (span) => span.childElementCount === 0 && span.textContent === category && isShown(span),
    )!;
    const clock = root.querySelector('[data-sign=pending]')?.getBoundingClientRect();
    const name = root.querySelector('[data-title-text]')!.getBoundingClientRect();
    const amount = root.querySelector('.figure')!.getBoundingClientRect();
    const {top, left} = root.getBoundingClientRect();
    const at = word.getBoundingClientRect();
    return {
      row: {
        height: root.getBoundingClientRect().height,
        categoryTop: at.top - top,
        categoryLeft: at.left - left,
        isCategoryWhole: word.scrollWidth <= word.clientWidth,
      },
      clock: clock && {
        isRightAfterTheName: clock.left >= name.right && clock.left - name.right < 12,
        isOnItsLine: clock.top >= name.top - 2 && clock.bottom <= name.bottom + 2,
        isClearOfTheAmount:
          clock.right <= amount.left ||
          clock.top >= amount.bottom - 1 ||
          clock.bottom <= amount.top + 1,
        isNameReadable: name.width >= 24,
      },
    };
  }, category);

test('a payment with a note, nine tags, a long name and a second amount that is pending and recurring keeps the height and the category of a payment without any', async ({
  page,
  bankData,
}) => {
  test.setTimeout(60_000);
  const payment = (name: string, extra: Partial<TestBankTransactionInput>) => ({
    amount: '-1234567',
    currency: 'HUF',
    bookingDate: '2026-08-22',
    transactionDate: '2026-08-22',
    description: `${name} ${LONG_REFERENCE}`,
    category: 'GROCERIES' as const,
    categoryStatus: 'COMPLETED' as const,
    ...extra,
  });
  await bankData({
    accounts: ['Example Household Account', 'Example Savings Account'].map((alias, index) => ({
      alias,
      transactions: index
        ? [payment('Example Plain', {})]
        : [
            payment('Example Signed', {
              bookingDate: null,
              pending: true,
              note: 'Split with the neighbours',
              tags: Array.from({length: 9}, (_, tag) => ({
                name: `Example tag number ${tag + 1}`,
                color: TAG_COLORS[tag % TAG_COLORS.length],
              })),
            }),
          ],
    })),
  });
  await worstCaseReply(page, '**/bank-transactions?**', async (route) => {
    const response = await route.fetch();
    const reply = (await response.json()) as BankTransactionsResponse;
    const transactions = reply.transactions.map((transaction) => ({
      ...transaction,
      recurring: transaction.note !== null,
    }));
    await fulfillJson<BankTransactionsResponse>(route, {...reply, transactions}, response);
  });
  for (const width of [1440, 1000, 390, 320]) {
    await page.setViewportSize({width, height: 900});
    for (const path of ['/transactions', '/transactions?search=Example']) {
      await page.goto(path);
      const {rows} = transactionList(page);
      await expect(rows).toHaveCount(2);
      const signed = rows.filter({hasText: 'Example Signed'});
      const plain = rows.filter({hasText: 'Example Plain'});
      await expect(rowParts(signed).open).toHaveAccessibleName(
        /, pending, recurring payment, note: Split with the neighbours, tagged Example tag number 1, .*Example tag number 9 Groceries /,
      );
      for (const at of [atUsualText, atLargeText])
        await at(page, async () => {
          const expected = (await placesOfSigns(plain, 'Groceries')).row;
          expect(await placesOfSigns(signed, 'Groceries'), `${path} at ${width}px`).toEqual({
            row: {
              isCategoryWhole: true,
              height: expect.closeTo(expected.height, 0),
              categoryTop: expect.closeTo(expected.categoryTop, 0),
              categoryLeft: expect.closeTo(expected.categoryLeft, 0),
            },
            clock: {
              isRightAfterTheName: true,
              isOnItsLine: true,
              isClearOfTheAmount: true,
              isNameReadable: true,
            },
          });
          await expectNoHorizontalOverflow(page);
        });
    }
  }
});

test("a row's signs say what they are under the pointer, and all together a moment after keyboard focus until Escape", async ({
  page,
  bankData,
}) => {
  const note = 'Two nights, breakfast included';
  await bankData({
    accounts: [
      {
        transactionsFetchedThrough: '2026-10-12',
        transactions: [
          {
            amount: '-240.00',
            bookingDate: null,
            transactionDate: '2026-10-12',
            pending: true,
            description: 'Example Hotel',
            note,
            tags: [
              {name: 'Rome trip', color: 'blue'},
              {name: 'Italy', color: 'orange'},
            ],
          },
          {amount: '-18.00', bookingDate: '2026-10-11', description: 'Example Museum'},
        ],
      },
    ],
  });
  await page.goto('/transactions');
  const hotel = transactionRow(page, 'Example Hotel');
  const bubble = page.locator('[data-layer=tooltip]');
  await expect(hotel.open).toHaveAccessibleName(
    new RegExp(`, pending, note: ${note}, tagged Italy, Rome trip `),
  );
  for (const [kind, says] of [
    ['pending', 'Pending'],
    ['note', note],
    ['tags', 'ItalyRome trip'],
  ]) {
    await hotel.open.locator(`[data-sign=${kind}]`).filter({visible: true}).hover();
    await expect(bubble).toHaveText(says);
    await page.mouse.move(0, 0);
    await expect(bubble).toHaveCount(0);
  }

  const details = transactionDetails(page);
  await transactionRow(page, 'Example Museum').open.click();
  await expect(details.heading('Example Museum')).toBeVisible();
  await hotel.open.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(hotel.open).toBeFocused();
  await expect(bubble).toHaveText(`Pending${note}ItalyRome trip`);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(bubble).toHaveCount(0);
  await expect(details.heading('Example Museum')).toBeVisible();
  await expect(hotel.open).toBeFocused();
});
