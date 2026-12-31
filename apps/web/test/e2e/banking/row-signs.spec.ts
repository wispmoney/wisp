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
import {runClock} from '../../utils/clock';
import {atLargeText, atUsualText, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {signsOf} from '../../utils/signs';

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
        /, pending, recurring, note: Split with the neighbours, tagged Example tag number 1, .*Example tag number 9 Groceries /,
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

for (const width of [1440, 1000, 390, 320])
  test(`at ${width}px every sign is whole, a name that ends in an ellipsis, or gone, wherever payments are listed`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(90_000);
    const names = ['Weekend with friends', 'Work expenses', 'Gym', 'Reimbursable by the insurance'];
    const payments = ['Example Hotel', 'Example Railway Station Kiosk', 'Example Taxi'].flatMap(
      (name, payee) =>
        names.map((_, index) => ({
          amount: `-${(payee + 1) * 1000 + index}.45`,
          bookingDate: `2026-10-${10 - payee}`.replace(/-(\d)$/, '-0$1'),
          counterpartyName: name,
          description: name,
          category: 'TRAVEL' as const,
          categoryStatus: 'COMPLETED' as const,
          note: index === 2 ? undefined : 'Split with the neighbours',
          tags: [...names.slice(index), ...names.slice(0, index)]
            .slice(0, index === 1 ? 1 : 4)
            .map((tag) => ({name: tag, color: TAG_COLORS[names.indexOf(tag)]})),
        })),
    );
    await bankData({
      accounts: ['Example Household Account', 'Example Savings Account'].map((alias, index) => ({
        alias,
        transactionsFetchedThrough: '2026-10-12',
        transactions: payments.filter((_, payment) => payment % 2 === index),
      })),
    });
    await page.clock.setFixedTime('2026-10-12T10:00:00Z');
    await page.setViewportSize({width, height: 900});
    const amount = encodeURIComponent('{"by":"amount","order":"DESC"}');
    const main = page.getByRole('main');
    for (const [path, scope] of [
      ['/transactions', main],
      [`/transactions?sort=${amount}`, main],
      ['/trends/categories/TRAVEL', page.getByRole('region', {name: 'Transactions'})],
      ['/', main],
    ] as const) {
      await page.goto(path);
      const rows = scope.getByRole('listitem').filter({has: page.locator('[data-title-text]')});
      await expect(rows.first()).toBeVisible();
      for (const [size, at] of [
        ['usual', atUsualText],
        ['150%', atLargeText],
      ] as const)
        await at(page, async () => {
          const {signs, faults} = await signsOf(rows);
          expect(faults, `${path}, ${size} text`).toEqual([]);
          expect(signs.length, `${path}, ${size} text`).toBeGreaterThan(0);
        });
    }
  });

const wholeSigns = (row: Locator) =>
  row.locator('[data-sign]').evaluateAll((signs) =>
    signs.flatMap((sign) => {
      const box = sign.getBoundingClientRect();
      let cut = box.width === 0;
      for (let around = sign.parentElement; around; around = around.parentElement) {
        if (!getComputedStyle(around).overflowY.match(/hidden|clip/)) continue;
        const {bottom, right} = around.getBoundingClientRect();
        cut ||= box.top >= bottom - 1 || box.left >= right - 1;
      }
      return cut ? [] : [(sign as HTMLElement).dataset.sign];
    }),
  );

const LONG_TAG = 'Reimbursable by the insurance next year';
const TOOLTIP_WAIT_MS = 1000;

async function reachByKeyboard(row: Locator) {
  await row.focus();
  await row.press('Shift+Tab');
  await row.page().keyboard.press('Tab');
  await expect(row).toBeFocused();
}

const groundsWithin = (bubble: Locator) =>
  bubble.evaluate((box) =>
    [...box.querySelectorAll('*:not([data-tag-dot])')]
      .map((part) => getComputedStyle(part).backgroundColor)
      .filter((ground) => ground !== 'rgba(0, 0, 0, 0)'),
  );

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
            category: 'HOUSING_AND_UTILITIES',
            categoryStatus: 'COMPLETED',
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
  await worstCaseReply(page, '**/bank-transactions?**', async (route) => {
    const response = await route.fetch();
    const reply = (await response.json()) as BankTransactionsResponse;
    const transactions = reply.transactions.map((transaction) => ({
      ...transaction,
      recurring: transaction.note !== null,
    }));
    await fulfillJson<BankTransactionsResponse>(route, {...reply, transactions}, response);
  });
  await page.goto('/transactions');
  const hotel = transactionRow(page, 'Example Hotel');
  const bubble = page.locator('[data-layer=tooltip]');
  await expect(hotel.open).toHaveAccessibleName(
    new RegExp(`, pending, recurring, note: ${note}, tagged Italy, Rome trip `),
  );
  await expect(hotel.open.locator('[data-sign=tags]').filter({visible: true})).toHaveText(
    /^Italy\+1/,
  );
  for (const [kind, says] of [
    ['pending', 'Pending'],
    ['recurring', 'Recurring'],
    ['note', note],
    ['tags', 'ItalyRome trip'],
  ]) {
    await hotel.open.locator(`[data-sign=${kind}]`).filter({visible: true}).hover();
    await expect(bubble).toHaveText(says);
    expect(await groundsWithin(bubble)).toEqual([]);
    await page.mouse.move(0, 0);
    await expect(bubble).toHaveCount(0);
  }

  const details = transactionDetails(page);
  await transactionRow(page, 'Example Museum').open.click();
  await expect(details.heading('Example Museum')).toBeVisible();
  await reachByKeyboard(hotel.open);
  await expect(bubble).toHaveText(`PendingRecurring${note}ItalyRome trip`);
  expect(await groundsWithin(bubble)).toEqual([]);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(bubble).toHaveCount(0);
  await expect(details.heading('Example Museum')).toBeVisible();
  await expect(hotel.open).toBeFocused();

  await hotel.open.click();
  await expect(details.heading('Example Hotel')).toBeVisible();
  await expect(details.root).toContainText(/12 Oct 2026(\s· [^·]+)?\s· Pending/);
  await details.close.click();
  expect(await wholeSigns(hotel.open)).toEqual(['pending', 'note', 'tags', 'recurring']);
  await page.setViewportSize({width: 320, height: 900});
  await atLargeText(page, async () => {
    expect(await wholeSigns(hotel.open)).toEqual(['pending', 'note', 'tags']);
  });
});

test('a single tag opens a tooltip under the pointer and by keyboard only while its name is cut off', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactionsFetchedThrough: '2026-10-12',
        transactions: [
          {
            amount: '-32.00',
            bookingDate: '2026-10-10',
            description: 'Example Pharmacy',
            tags: [{name: LONG_TAG, color: 'violet'}],
          },
          {
            amount: '-7.50',
            bookingDate: '2026-10-09',
            description: 'Example Bakery',
            tags: [{name: 'Gym', color: 'teal'}],
          },
        ],
      },
    ],
  });
  await page.clock.install();
  await page.goto('/transactions');
  const bubble = page.locator('[data-layer=tooltip]');
  const cut = transactionRow(page, 'Example Pharmacy').open;
  const whole = transactionRow(page, 'Example Bakery').open;
  const tagsOf = (row: Locator) => row.locator('[data-sign=tags]').filter({visible: true});

  await tagsOf(cut).hover();
  await expect(bubble).toHaveText(LONG_TAG);
  await tagsOf(whole).hover();
  await runClock(page, TOOLTIP_WAIT_MS);
  await expect(bubble).toHaveCount(0);

  await page.mouse.move(0, 0);
  await reachByKeyboard(cut);
  await expect(bubble).toHaveText(LONG_TAG);
  await reachByKeyboard(whole);
  await runClock(page, TOOLTIP_WAIT_MS);
  await expect(bubble).toHaveCount(0);
});

for (const width of [390, 320])
  test(`at ${width}px with 150% text there is room beside a tooltip with a long note or tag`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankData({
      accounts: [
        {
          transactionsFetchedThrough: '2026-10-12',
          transactions: [
            {
              amount: '-32.00',
              bookingDate: '2026-10-10',
              description: 'Example Pharmacy',
              note: 'Paid in advance, the insurance pays it back after the yearly statement',
              tags: [{name: LONG_TAG, color: 'violet'}],
            },
          ],
        },
      ],
    });
    await page.goto('/transactions');
    const row = transactionRow(page, 'Example Pharmacy').open;
    const bubble = page.locator('[data-layer=tooltip]');
    const expectRoomBeside = async () => {
      await expect(bubble).toHaveCount(1);
      const box = await boxOf(bubble);
      expect(Math.round(box.x)).toBeGreaterThanOrEqual(14);
      expect(Math.round(width - box.x - box.width)).toBeGreaterThanOrEqual(14);
    };
    await atLargeText(page, async () => {
      for (const kind of ['note', 'tags']) {
        await row.locator(`[data-sign=${kind}]`).filter({visible: true}).hover();
        await expectRoomBeside();
        await page.mouse.move(0, 0);
        await expect(bubble).toHaveCount(0);
      }
      await reachByKeyboard(row);
      await expectRoomBeside();
    });
  });

test('a tag keeps its ground while its row is pressed, and takes the one of an open row once the row is open', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await bankData({
    accounts: [
      {
        transactions: [
          {
            amount: '-12.50',
            bookingDate: '2026-08-24',
            description: 'Example Shop',
            tags: [{name: 'Example trip', color: 'blue'}],
          },
        ],
      },
    ],
  });
  await page.goto('/transactions');
  const row = transactionRow(page, 'Example Shop');
  const tag = row.root.locator('[data-tag-label]').filter({visible: true});
  const ground = () => tag.evaluate((label) => getComputedStyle(label).backgroundColor);
  await row.open.hover();
  const atRest = await ground();
  await page.mouse.down();
  expect(await row.open.evaluate((button) => button.matches(':active'))).toBe(true);
  expect(await ground()).toBe(atRest);
  await page.mouse.up();
  await expect(transactionDetails(page).heading('Example Shop')).toBeVisible();
  await expect.poll(ground).not.toBe(atRest);
});
