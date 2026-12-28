import type {Locator, Page} from '@playwright/test';
import type {BankTransaction, BankTransactionCategoryImpact} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';

import {API_URL, APP_ORIGIN_HEADERS, expect, paymentDetails, test} from '../../fixtures';
import {
  aiReply,
  errorReply,
  fulfillJson,
  holdRequests,
  loseReplies,
  rateLimited,
} from '../../utils/api-mocks';
import {
  OTHERS,
  SHOP,
  SHOPPING_BY_AI,
  impactStep,
  openCorrection,
  otherPayment,
} from '../../utils/category-correction';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectTheme,
  isInScroller,
  storeTheme,
  swipe,
} from '../../utils/layout';
import {countAfterToasts, setToastsPaused, toasts} from '../../utils/toasts';
import {pickTransactionCategory} from '../../utils/transaction-category';
import {REFUSED, correctionUrl, dropConnectionAfter} from '../../utils/transaction-correction';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

type ImpactRow = BankTransactionCategoryImpact['transactions'][number];

async function storedRow(page: Page, id: string) {
  const response = await page.request.get(`${API_URL}/bank-transactions/${id}`, {
    headers: APP_ORIGIN_HEADERS,
  });
  return (await response.json()) as BankTransaction;
}

const categoryOf = async (page: Page, id: string) => (await storedRow(page, id)).category;
const categoriesOf = (page: Page, ids: string[]) =>
  Promise.all(ids.map((id) => categoryOf(page, id)));

async function impactRow(page: Page, id: string): Promise<ImpactRow> {
  const row = await storedRow(page, id);
  return {
    id: row.id,
    date: row.date,
    transactionDate: row.transactionDate,
    bookingDate: row.bookingDate,
    displayDescription: row.displayDescription,
    amount: row.amount,
    currency: row.currency,
    amountInBaseCurrency: row.amountInBaseCurrency,
    category: row.category,
    categoryStatus: row.categoryStatus,
    categorySource: row.categorySource,
    leftOutOfTotals: row.leftOutOfTotals,
    bankAccountHidden: row.bankAccountHidden,
  };
}

// apps/web/docs/env-boundaries.md, "E2E stack": AI categorization is off.
async function offerRecheck(page: Page, id: string, rows: ImpactRow[], total = rows.length) {
  await aiReply(page, `**/bank-transactions/${id}/category-impact?**`, (route) =>
    fulfillJson<BankTransactionCategoryImpact>(route, {
      action: 'RECHECK',
      category: null,
      total,
      transactions: rows,
    }),
  );
}

const UNCONFIRMED = "Couldn't confirm whether the change was saved. Try again.";
const PREVIEW_FAILED = "Couldn't preview the category changes. Nothing was saved. Try again.";
const outside = (scope: Locator) =>
  scope.evaluate((root) =>
    [...root.querySelectorAll('*')]
      .filter((node) => node.getBoundingClientRect().right > root.getBoundingClientRect().right + 1)
      .map((node) => node.textContent),
  );

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

  test('a finger scrolls the category drawer over the details to its last category and leaves both in place', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Touch gestures are sent with Chromium DevTools.');
    await storeTheme(page, 'dark');
    await openCorrection(page, bankData);
    await expectTheme(page, 'dark');
    const details = paymentDetails(page);
    const sheet = page.getByRole('dialog', {name: 'Transaction category'});
    await animationsSettled(details.root);
    await details.category.click();
    await animationsSettled(sheet);
    await expectOnCard(sheet);
    await storeTheme(page, 'light');
    await page.reload();
    await expectTheme(page, 'light');
    await animationsSettled(details.root);
    const detailsTop = (await boxOf(details.root)).y;
    await details.category.click();
    await animationsSettled(sheet);
    await expectOnCard(sheet);
    const frame = await boxOf(sheet);
    const last = sheet.getByRole('listitem').last();
    const lastInSheet = () => isInScroller(last);
    expect(await lastInSheet()).toBe(false);

    await expect(async () => {
      if (!(await lastInSheet()))
        await swipe(page, frame.x + frame.width / 2, frame.y + frame.height - 40, frame.y + 120);
      expect(await lastInSheet()).toBe(true);
    }).toPass();
    expect((await boxOf(sheet)).y).toBe(frame.y);
    expect((await boxOf(details.root)).y).toBe(detailsTop);
  });
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}});

  test('the category sheet opens on its first choice, scrolls to its last by wheel, and Escape gives focus back', async ({
    page,
    bankData,
  }) => {
    await openCorrection(page, bankData);
    const details = paymentDetails(page);
    await details.category.click();
    const sheet = page.getByRole('dialog', {name: 'Transaction category'});
    const lastChoice = sheet.getByRole('listitem').last();
    await animationsSettled(sheet);
    await expect(sheet.getByRole('listitem').first().getByRole('button')).toBeFocused();
    const lastInSheet = () => isInScroller(lastChoice);
    expect(await lastInSheet()).toBe(false);
    await sheet.getByRole('listitem').first().hover();
    await expect(async () => {
      if (!(await lastInSheet())) await page.mouse.wheel(0, 120);
      expect(await lastInSheet()).toBe(true);
    }).toPass();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(details.category).toBeFocused();
  });
});

const LAYOUTS = [
  {viewport: {width: 1440, height: 900}, narrow: {width: 1440, height: 900}, actionHeight: 32},
  {viewport: {width: 390, height: 844}, narrow: {width: 320, height: 640}, actionHeight: 44},
];

for (const {viewport, narrow, actionHeight} of LAYOUTS) {
  test.describe(`category correction at ${viewport.width}px`, () => {
    test.use({viewport});
    const isOverThePage = viewport.width < 1000;

    test('previews before saving and groups the other payments by the category they move from', async ({
      page,
      bankData,
    }, testInfo) => {
      const {writes} = await openCorrection(page, bankData);
      await pickTransactionCategory(page, 'Travel');
      const step = impactStep(page);
      await expect(step).toBeVisible();
      expect(writes).toEqual([]);
      await expect(step).toContainText('This payment moves');
      await expect(
        step.getByRole('heading', {name: `3 other ${SHOP} payments can follow:`, exact: true}),
      ).toBeVisible();
      const shopping = step.getByRole('checkbox', {name: 'Shopping to Travel', exact: true});
      const food = step.getByRole('checkbox', {name: 'Eating out to Travel', exact: true});
      await expect(shopping).toBeChecked();
      await expect(food).toBeChecked();
      await expect(step.getByRole('checkbox')).toHaveCount(2);
      await expect(step.getByRole('button', {name: 'Just this one', exact: true})).toBeVisible();
      const moveAll = step.getByRole('button', {name: 'Move all 3 to Travel', exact: true});
      await expect(moveAll).toBeVisible();
      const shoppingRows = step.getByRole('button', {name: '2 Shopping payments', exact: true});
      await expect(shoppingRows).toHaveAttribute('aria-expanded', 'false');
      await shoppingRows.click();
      await animationsSettled(step);
      await expect(shoppingRows).toHaveAttribute('aria-expanded', 'true');
      const first = step.getByRole('checkbox', {name: `${SHOP}, 9 Sep 2026, -€12.00`, exact: true});
      const third = step.getByRole('checkbox', {name: `${SHOP}, 7 Sep 2026, -€12.00`, exact: true});
      await expect(first).toBeChecked();
      await expect(third).toBeChecked();
      await expect(step).toContainText('€12.00');
      for (const icon of await step.getByTestId('category-icon').all()) {
        const box = await boxOf(icon);
        expect([box.width, box.height]).toEqual([20, 20]);
      }
      const actions = await Promise.all(
        ['Move all 3 to Travel', 'Just this one', 'Cancel'].map((name) =>
          boxOf(step.getByRole('button', {name, exact: true})),
        ),
      );
      expect(actions.map((box) => box.height)).toEqual(Array(3).fill(actionHeight));
      expect(actions[0].y).toBeLessThan(actions[1].y);
      expect((await boxOf(shoppingRows)).height).toBeGreaterThanOrEqual(44);
      const firstRow = await boxOf(first.locator('xpath=ancestor::label[1]'));
      expect([firstRow.height, firstRow.width]).toEqual([60, (await boxOf(step)).width]);
      const tile = await boxOf(step.getByTestId('merchant-logo-tile').first());
      expect([tile.width, tile.height]).toEqual([36, 36]);
      await expectNoHorizontalOverflow(page);
      await testInfo.attach('category-impact', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    });

    test('applies only the ticked rows, and Escape while saving waits for the save', async ({
      page,
      bankData,
    }) => {
      const {id, others, writes} = await openCorrection(page, bankData);
      const details = paymentDetails(page);
      await pickTransactionCategory(page, 'Travel');
      const step = impactStep(page);
      const shopping = step.getByRole('checkbox', {name: 'Shopping to Travel', exact: true});
      const food = step.getByRole('checkbox', {name: 'Eating out to Travel', exact: true});
      const shoppingRows = step.getByRole('button', {name: '2 Shopping payments', exact: true});
      await shoppingRows.click();
      await expect(shoppingRows).toHaveAttribute('aria-expanded', 'true');
      await step.getByText('Shopping', {exact: true}).click();
      await expect(shopping).not.toBeChecked();
      await expect(shoppingRows).toHaveText('0 of 2 payments');
      await step.getByText('Shopping', {exact: true}).click();
      await expect(shopping).toBeChecked();
      await step
        .getByRole('checkbox', {name: `${SHOP}, 7 Sep 2026, -€12.00`, exact: true})
        .uncheck();
      await expect(shopping).toHaveAttribute('aria-checked', 'mixed');
      await expect(shoppingRows).toHaveText('1 of 2 payments');
      await food.uncheck();
      const releaseRefresh = await holdRequests(page, '**/bank-transactions?**');
      await step.getByRole('button', {name: 'Move 1 to Travel', exact: true}).click();
      try {
        await expect(step.getByRole('button', {name: 'Saving…'})).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(step.getByRole('button', {name: 'Saving…'})).toBeVisible();
        await expect.poll(() => writes.length).toBe(1);
        await expect(step.getByText('Uncategorized', {exact: true})).toBeVisible();
      } finally {
        releaseRefresh();
      }
      await expect(step).toBeHidden();
      expect(writes).toEqual([{id, category: 'TRAVEL', applyToTransactionIds: [others[0]]}]);
      await expect(details.category).toHaveText('Travel');
      await expect(details.category).toBeFocused();
      expect(await categoriesOf(page, others)).toEqual(['TRAVEL', 'EATING_OUT', 'SHOPPING']);
    });

    for (const {dismissal, dismiss} of [
      {
        dismissal: 'Cancel',
        dismiss: (step: Locator) => step.getByRole('button', {name: 'Cancel', exact: true}).click(),
      },
      {dismissal: 'Escape', dismiss: (step: Locator) => step.page().keyboard.press('Escape')},
      ...(isOverThePage
        ? [
            {
              dismissal: 'A press outside',
              dismiss: async (step: Locator) => {
                const page = step.page();
                await expect(page.locator('[data-vaul-overlay][data-state=closed]')).toHaveCount(0);
                await page.mouse.click(5, 5);
              },
            },
          ]
        : []),
    ]) {
      test(`${dismissal} preserves an uncategorized transaction and its details`, async ({
        page,
        bankData,
      }) => {
        const {id, writes} = await openCorrection(page, bankData);
        const details = paymentDetails(page);
        await pickTransactionCategory(page, 'Travel');
        const step = impactStep(page);
        await expect(step).toBeVisible();
        await dismiss(step);
        await expect(step).toBeHidden();
        await expect(details.root).toBeVisible();
        await expect(details.category).toHaveText('Uncategorized');
        await expect(details.category).toBeFocused();
        expect(writes).toEqual([]);
        expect(await categoryOf(page, id)).toBeNull();
        await pickTransactionCategory(page, 'Travel');
        await expect(
          step.getByRole('checkbox', {name: 'Eating out to Travel', exact: true}),
        ).toBeChecked();
      });
    }

    test('the step gives the focus back to the category in sight, also when the details were scrolled while it loaded', async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width: viewport.width, height: 420});
      await openCorrection(page, bankData);
      const details = paymentDetails(page);
      const step = impactStep(page);
      const release = await holdRequests(page, '**/category-impact?**');
      try {
        await pickTransactionCategory(page, 'Travel');
        await expect(details.categoryStatus).toHaveText('Checking other transactions…');
        await animationsSettled(details.root);
        await details.category.hover();
        await expect(async () => {
          await page.mouse.wheel(0, 300);
          await expect(details.category).not.toBeInViewport({timeout: 200});
        }).toPass();
      } finally {
        release();
      }
      await expect(step).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(step).toBeHidden();
      await expect(details.category).toBeFocused();
      await expect(details.category).toBeInViewport();
    });

    test("other payments in the corrected payment's own category are listed by themselves and only the ticked ones move", async ({
      page,
      bankData,
    }) => {
      const {id, others, writes} = await openCorrection(
        page,
        bankData,
        OTHERS.map((row) => ({...row, category: 'SHOPPING'})),
        SHOPPING_BY_AI,
      );
      await pickTransactionCategory(page, 'Travel');
      const step = impactStep(page);
      await expect(step).toContainText('This payment moves');
      await expect(step.getByText('Shopping', {exact: true})).toHaveCount(1);
      await expect(step.getByRole('checkbox')).toHaveCount(3);
      for (const day of [9, 8, 7])
        await expect(
          step.getByRole('checkbox', {name: `${SHOP}, ${day} Sep 2026, -€12.00`, exact: true}),
        ).toBeChecked();
      await expect(
        step.getByRole('button', {name: 'Move all 3 to Travel', exact: true}),
      ).toBeVisible();
      await step.getByText('8 Sep 2026', {exact: true}).click();
      await step.getByRole('button', {name: 'Move 2 to Travel', exact: true}).click();
      await expect(step).toBeHidden();
      expect(writes).toEqual([
        {id, category: 'TRAVEL', applyToTransactionIds: [others[0], others[2]]},
      ]);
      expect(await categoriesOf(page, others)).toEqual(['TRAVEL', 'SHOPPING', 'TRAVEL']);
    });

    for (const one of [
      {
        kind: 'a payment under another name and category',
        corrected: {},
        other: otherPayment('2026-09-09', 'SHOPPING', {
          description: 'ExampleRegionalDepartmentStoreTerminal202AtTheStationHall',
          amount: '-98765432.10',
        }),
        offer: async () => {},
        title: 'Move the other matching payment to Travel too?',
        facts:
          'ExampleRegionalDepartmentStoreTerminal202AtTheStationHall-€98,765,432.109 Sep 2026Shopping',
        confirm: 'Move both to Travel',
        note: 'This payment moves',
      },
      {
        kind: 'a payment AI re-checks from the same category',
        corrected: SHOPPING_BY_AI,
        other: otherPayment('2026-09-09', 'SHOPPING'),
        offer: async (page: Page, id: string, otherId: string) =>
          offerRecheck(page, id, [await impactRow(page, otherId)]),
        title: `Let AI re-check the other ${SHOP} payment?`,
        facts: `${SHOP}-€12.009 Sep 2026`,
        confirm: 'Re-check the other one',
        note: 'It can end up in a different category.',
      },
    ] as const) {
      test(`one other payment, ${one.kind}, shows as a plain row and follows on the first action`, async ({
        page,
        bankData,
      }) => {
        await page.setViewportSize(narrow);
        const {id, others, writes} = await openCorrection(
          page,
          bankData,
          [one.other],
          one.corrected,
        );
        await one.offer(page, id, others[0]);
        await pickTransactionCategory(page, 'Travel');
        const step = page.getByRole('region', {name: one.title, exact: true});
        await expect(step.getByRole('heading')).toHaveText([one.title]);
        const other = step.locator('header + div');
        await expect(other).toHaveText(one.facts);
        await animationsSettled(step);
        const tile = await boxOf(other.getByTestId('merchant-logo-tile'));
        expect([tile.width, tile.height]).toEqual([36, 36]);
        expect((await boxOf(other)).width).toBe((await boxOf(step)).width);
        await expect(step.getByRole('checkbox')).toHaveCount(0);
        await expect(step.getByRole('button')).toHaveText([one.confirm, 'Just this one', 'Cancel']);
        await expect(step).toContainText(one.note);
        await atLargeText(page, async () => expect(await outside(step)).toEqual([]));
        await step.getByRole('button', {name: one.confirm, exact: true}).click();
        await expect(step).toBeHidden();
        expect(writes).toEqual([{id, category: 'TRAVEL', applyToTransactionIds: [others[0]]}]);
      });
    }

    test('Just this one sends an empty selection and leaves the other payments as they are', async ({
      page,
      bankData,
    }) => {
      const {id, others, writes} = await openCorrection(page, bankData);
      await pickTransactionCategory(page, 'Travel');
      const step = impactStep(page);
      await step.getByRole('button', {name: 'Just this one', exact: true}).click();
      await expect(step).toBeHidden();
      expect(writes).toEqual([{id, category: 'TRAVEL', applyToTransactionIds: []}]);
      expect(await categoriesOf(page, [id, ...others])).toEqual([
        'TRAVEL',
        'SHOPPING',
        'EATING_OUT',
        'SHOPPING',
      ]);
    });

    test('a payment with no other matching payments saves straight away, showing Saving… and then the saved category', async ({
      page,
      bankData,
    }) => {
      const {id, writes} = await openCorrection(page, bankData, []);
      const details = paymentDetails(page);
      const releaseSave = await holdRequests(page, `**/bank-transactions/${id}/category`);
      const hint = details.category.locator('[data-text]').first();
      try {
        await pickTransactionCategory(page, 'Travel');
        await expect(details.categoryStatus).toHaveText('Saving…');
        await expect(hint).toHaveAttribute('data-text', 'Saving…');
        await expect(details.category).toBeDisabled();
        await expect(details.category).toBeFocused();
        await expect(page.getByRole('region', {name: /too\?$/})).toHaveCount(0);
      } finally {
        releaseSave();
      }
      await expect(details.category).toHaveText('Travel');
      await expect(details.category).toBeFocused();
      await expect(details.categoryStatus).toHaveText('Manual');
      const labelBox = await boxOf(
        details.root.getByRole('term').getByText('Category', {exact: true}),
      );
      const fieldBox = await boxOf(details.category);
      await expect(hint).toHaveAttribute('data-text', 'Manual');
      const hintBox = await boxOf(hint);
      expect(labelBox.x + labelBox.width, 'the label sits left of the field').toBeLessThanOrEqual(
        fieldBox.x,
      );
      expect(hintBox.y, 'the source sits inside the field').toBeGreaterThanOrEqual(fieldBox.y);
      expect(hintBox.y + hintBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height);
      expect(writes).toEqual([{id, category: 'TRAVEL', applyToTransactionIds: []}]);
    });

    for (const {total, notice} of [
      {total: 600, notice: 'The 100 older payments stay as they are.'},
      {total: 501, notice: 'The 1 older payment stays as it is.'},
    ])
      test(`previews AI rechecks of the newest 500 of ${total}, and says the rest stay as they are`, async ({
        page,
        bankData,
      }) => {
        const {id, others, writes} = await openCorrection(page, bankData);
        const shown = [
          ...(await Promise.all(others.map((other) => impactRow(page, other)))),
          ...Array.from({length: 497}, () => ({
            id: randomUUID(),
            date: '2026-08-01',
            transactionDate: '2026-08-01',
            bookingDate: '2026-08-01',
            displayDescription: SHOP,
            amount: '-12.00000000',
            currency: 'EUR',
            amountInBaseCurrency: '-12.00',
            category: 'SHOPPING' as const,
            categoryStatus: 'COMPLETED' as const,
            categorySource: 'HISTORY' as const,
            leftOutOfTotals: false,
            bankAccountHidden: false,
          })),
        ];
        await offerRecheck(page, id, shown, total);
        await pickTransactionCategory(page, 'Travel');
        const step = impactStep(
          page,
          `Let AI re-check the newest 500 of ${total} other ${SHOP} payments?`,
        );
        await expect(step).toContainText('Each can end up in a different category.');
        await expect(step).toContainText(notice);
        await expect(
          step.getByRole('checkbox', {name: 'Shopping to AI re-checks', exact: true}),
        ).toBeChecked();
        await expect(step.getByText('AI re-checks', {exact: true})).toHaveCount(2);
        await expect(step.locator('svg.lucide-arrow-right')).toHaveCount(1);
        await step.getByRole('button', {name: 'Re-check newest 500', exact: true}).click();
        await expect(step).toBeHidden();
        expect(writes).toEqual([
          {id, category: 'TRAVEL', applyToTransactionIds: shown.map((row) => row.id)},
        ]);
      });

    test('does not save after a preview failure, and says when it was rate-limited', async ({
      page,
      bankData,
    }) => {
      const {id, writes} = await openCorrection(page, bankData);
      await rateLimited(page, `**/bank-transactions/${id}/category-impact?**`, {
        body: {statusCode: 429, message: 'Too Many Requests'},
      });
      await pickTransactionCategory(page, 'Travel');
      await expect(toasts(page)).toContainText(
        `${PREVIEW_FAILED}Too many requests. Try again in a moment.`,
      );
      expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
      await expect(paymentDetails(page).category).toHaveText('Uncategorized');
      expect(writes).toEqual([]);
    });

    test('an expired session during the preview signs out without saving', async ({
      page,
      bankData,
    }) => {
      const {id, writes} = await openCorrection(page, bankData);
      await errorReply(page, `**/bank-transactions/${id}/category-impact?**`, {
        status: 401,
        body: {statusCode: 401, message: 'Unauthorized'},
      });
      await pickTransactionCategory(page, 'Travel');
      await expect(page.getByText('You were logged out')).toBeVisible();
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByText(PREVIEW_FAILED)).toHaveCount(0);
      expect(writes).toEqual([]);
    });

    test('closing a pending preview neither saves later nor marks Wisp offline', async ({
      page,
      bankData,
    }) => {
      const {id, writes} = await openCorrection(page, bankData, []);
      await page.clock.install();
      await page.clock.resume();
      let healthReads = 0;
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith('/health')) healthReads++;
      });
      const preview = `**/bank-transactions/${id}/category-impact?**`;
      const releasePreview = await holdRequests(page, preview);
      try {
        const requested = page.waitForRequest(preview);
        await pickTransactionCategory(page, 'Travel');
        await requested;
        await paymentDetails(page).close.click();
        await expect(paymentDetails(page).root).toBeHidden();
        await page.clock.runFor(11_000);
        await expect(page.getByRole('status').filter({hasText: /^Offline/})).toHaveCount(0);
        expect(healthReads).toBe(0);
        const response = page.waitForResponse(preview);
        releasePreview();
        await response;
        await page.clock.runFor(100);
        expect(writes).toEqual([]);
        expect(await categoryOf(page, id)).toBeNull();
      } finally {
        releasePreview();
      }
    });

    test('a stalled preview keeps the normal read deadline and releases the picker', async ({
      page,
      bankData,
    }) => {
      test.setTimeout(30_000);
      const {id, writes} = await openCorrection(page, bankData);
      const details = paymentDetails(page);
      const releasePreview = await holdRequests(
        page,
        `**/bank-transactions/${id}/category-impact?**`,
      );
      try {
        await pickTransactionCategory(page, 'Travel');
        await expect(details.categoryStatus).toContainText('Checking other transactions');
        await expect(page.getByText(PREVIEW_FAILED)).toBeVisible({timeout: 20_000});
        await expect(details.category).toBeEnabled();
        expect(writes).toEqual([]);
      } finally {
        releasePreview();
      }
    });

    for (const {failure, failSave, message} of [
      {
        failure: 'failed',
        failSave: errorReply,
        message: "Couldn't save the transaction category. Try again.",
      },
      {failure: 'rate-limited', failSave: rateLimited, message: 'Too many requests'},
    ]) {
      test(`reports a ${failure} save once and keeps the selection so it can be retried`, async ({
        page,
        bankData,
      }) => {
        const {id, others, writes} = await openCorrection(page, bankData);
        await failSave(page, `**/bank-transactions/${id}/category`, {...REFUSED, times: 1});
        await pickTransactionCategory(page, 'Travel');
        const step = impactStep(page);
        const food = step.getByRole('checkbox', {name: 'Eating out to Travel', exact: true});
        await food.uncheck();
        const move = step.getByRole('button', {name: 'Move 2 to Travel', exact: true});
        await move.click();
        await expect(page.getByText(message, {exact: true})).toBeVisible();
        expect(await countAfterToasts(page, toasts(page))).toBe(1);
        await expect(food).not.toBeChecked();
        expect(writes).toEqual([]);
        await move.click();
        await expect(step).toBeHidden();
        expect(writes).toEqual([
          {id, category: 'TRAVEL', applyToTransactionIds: [others[0], others[2]]},
        ]);
        expect(await categoriesOf(page, others)).toEqual(['TRAVEL', 'EATING_OUT', 'TRAVEL']);
      });
    }

    test('while a lost save is unconfirmed the other payments stay as sent, and trying again sends the same save', async ({
      page,
      bankData,
    }) => {
      const {id, others} = await openCorrection(page, bankData);
      const lost = await loseReplies(page, correctionUrl(id), {times: 2});
      await pickTransactionCategory(page, 'Travel');
      const step = impactStep(page);
      const food = step.getByRole('checkbox', {name: 'Eating out to Travel', exact: true});
      await food.uncheck();
      const move = step.getByRole('button', {name: 'Move 2 to Travel', exact: true});
      await move.click();
      await expect(toasts(page)).toHaveText(UNCONFIRMED);
      expect(await countAfterToasts(page, toasts(page))).toBe(1);
      await expect(food).toBeDisabled();
      await expect(step.getByRole('button', {name: 'Just this one'})).toBeDisabled();

      const again = page.waitForRequest(correctionUrl(id));
      await move.click();
      expect((await again).postDataJSON()).toEqual(lost[0].postDataJSON());
      await expect(step).toBeHidden();
      expect(await categoriesOf(page, others)).toEqual(['TRAVEL', 'EATING_OUT', 'TRAVEL']);
    });

    test('a save made as the connection dropped keeps its step when it returns, and the next try finds it', async ({
      page,
      bankData,
    }) => {
      const {id, others} = await openCorrection(page, bankData);
      const {lost, reconnect} = await dropConnectionAfter(page, correctionUrl(id));
      await pickTransactionCategory(page, 'Travel');
      const step = impactStep(page);
      const move = step.getByRole('button', {name: 'Move all 3 to Travel'});
      await move.click();
      await expect(page.getByText(UNCONFIRMED)).toBeVisible();
      await setToastsPaused(page, true);
      const read = page.waitForResponse(/recurring/);
      await reconnect();
      await read;
      const again = page.waitForRequest(correctionUrl(id));
      await move.click();
      expect((await again).postDataJSON()).toEqual(lost[0].postDataJSON());
      await expect(step).toBeHidden();
      await expect(page.getByText(UNCONFIRMED)).toHaveCount(0);
      expect(await categoriesOf(page, others)).toEqual(['TRAVEL', 'TRAVEL', 'TRAVEL']);
    });

    test('a payment alone whose save is unconfirmed is saved again as the same change when its category is picked again', async ({
      page,
      bankData,
    }) => {
      const {id} = await openCorrection(page, bankData, []);
      const lost = await loseReplies(page, correctionUrl(id), {times: 2});
      await pickTransactionCategory(page, 'Travel');
      await expect(toasts(page)).toHaveText(UNCONFIRMED);
      expect(await countAfterToasts(page, toasts(page))).toBe(1);

      const again = page.waitForRequest(correctionUrl(id));
      await pickTransactionCategory(page, 'Travel');
      expect((await again).postDataJSON()).toEqual(lost[0].postDataJSON());
      await expect(paymentDetails(page).category).toContainText('Travel');
    });
  });
}
