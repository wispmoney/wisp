import type {BankTransactionCategoryImpact, ErrorResponse} from '@wisp/contracts';

import {expect, merchantDetails, test, transactionDetails, transactionList} from '../../fixtures';
import {
  TOO_MANY_REQUESTS,
  aiReply,
  errorReply,
  fulfillJson,
  holdRequests,
  rateLimited,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {expectEscapeClears, tabTo} from '../../utils/keyboard';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectNoHorizontalOverflow,
  isInScroller,
  isLineAbove,
  layoutShifts,
  pastTheCover,
  scrollUnderFinger,
} from '../../utils/layout';
import {watchSteps} from '../../utils/steps';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {categorizeElsewhere} from '../../utils/transaction-category';
import {
  BAKERY,
  BREAKDOWN_URL,
  FOLLOWED,
  LIST_URL,
  MANUAL,
  NOW,
  REFUSED,
  UNCATEGORIZED,
  UNDO_URL,
  bakery,
  correctionUrl,
  impactUrl,
  messageFit,
  openFirst,
  payment,
  places,
  readListAgain,
  reviewWithSecondTicked,
  row,
  stored,
} from '../../utils/transaction-correction';
import {chooseCategory} from '../../utils/transaction-details';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', viewport: {width: 1280, height: 900}});

for (const {name, viewport} of [
  {name: 'phone', viewport: {width: 390, height: 844}},
  {name: 'desktop', viewport: {width: 1280, height: 900}},
]) {
  test.describe(`on a ${name}`, () => {
    test.use({viewport});

    test('a correction previews what moves, then changes the transaction and the similar one ticked', async ({
      page,
      bankData,
    }) => {
      const {ids, writes, details} = await openFirst(page, bankData);
      const [first, second, third] = ids;
      await expect(details.category).toHaveText('CategoryChoose a category');
      await details.category.click();
      await expect(details.categoryReason).toHaveText(
        "Couldn't be categorized. Choose a category.",
      );
      await details.option('Groceries').click();
      await expect(details.similar).toHaveAccessibleName('2 similar transactions');
      await expect(details.similar.getByRole('checkbox', {name: /€/, checked: false})).toHaveCount(
        2,
      );
      await expect(details.update).toHaveAccessibleName('Update 1 transaction');
      await expect(details.effect).toHaveAccessibleName('December 2026 · All accounts');
      for (const heading of [details.similar, details.effect])
        await expect(heading.getByRole('heading')).toHaveCSS('font-family', /^"?Geist/);
      await expect(details.effect).toContainText(
        'Uncategorized€74.80 becomes €62.40Groceries€0.00 becomes €12.40',
      );
      await details.similar.getByRole('checkbox', {name: /-€8\.10/}).click();
      await expect(details.effect).toContainText(
        'Uncategorized€74.80 becomes €54.30Groceries€0.00 becomes €20.50',
      );
      expect(writes).toEqual([]);
      const release = await holdRequests(page, /\/bank-transactions\?/);
      try {
        await details.button('Update 2 transactions').click();
        await expect.poll(() => release.held.length).toBeGreaterThan(0);
        await expect(details.category).toHaveText('2 updatedGroceries');
        await expect(details.root.getByRole('status')).toHaveText('2 transactions updated');
        await expect(details.undo).toBeVisible();
      } finally {
        release();
      }
      expect(writes).toEqual([
        {
          id: first,
          category: 'GROCERIES',
          followUps: [{transactionId: second, category: 'GROCERIES'}],
        },
      ]);
      expect(await stored(page, [first, second, third])).toEqual([MANUAL, FOLLOWED, UNCATEGORIZED]);
      await details.close.click();
      await expect(row(page, '-€8.10').line).toContainText('Groceries');
      await expect(row(page, '-€6.30').line).toContainText('Uncategorized');
    });

    test('a correction leaves a similar transaction as it is when choices made elsewhere change what it would get, and says so', async ({
      page,
      bankData,
    }) => {
      const {ids, details} = await reviewWithSecondTicked(page, bankData);
      const [first, second, third] = ids;
      await expect(details.update).toHaveAccessibleName('Update 2 transactions');
      await categorizeElsewhere(page, third, 'HEALTH');
      let failing = true;
      await rateLimited(page, LIST_URL, {when: () => failing});

      await details.update.click();

      const saved = /^Saved\. 1 similar transaction stays as it was/;
      await expect(details.message).toHaveText(saved);
      await expect(details.message).toContainText("Couldn't refresh the rest.");
      await expect(details.category).toContainText('Groceries');
      await atLargeText(page, async () => {
        for (const width of [320, 1000]) {
          await page.setViewportSize({width, height: 844});
          await animationsSettled(details.root);
          expect(await messageFit(details), `at ${width}px`).toEqual({
            sideways: 0,
            coversName: false,
          });
        }
      });
      failing = false;
      await details.button('Try again').click();
      await expect(details.message).toHaveText('Saved. 1 similar transaction stays as it was.');
      expect(await stored(page, [first, second])).toEqual([MANUAL, UNCATEGORIZED]);
      await details.undo.click();
      await expect(details.root.getByRole('status')).toHaveText('Change undone');
      await expect(details.message).toBeHidden();
    });

    test('a tick is taken off when a fresh preview would send the similar transaction back to be categorized', async ({
      page,
      bankData,
    }) => {
      const {ids, writes, details} = await reviewWithSecondTicked(page, bankData);
      await expect(details.update).toHaveAccessibleName('Update 2 transactions');
      // apps/web/docs/env-boundaries.md, "E2E stack": AI categorization is off.
      await aiReply(page, impactUrl(ids[0]), async (route) => {
        const response = await route.fetch();
        const impact = (await response.json()) as BankTransactionCategoryImpact;
        await fulfillJson<BankTransactionCategoryImpact>(
          route,
          {...impact, action: 'RECHECK', category: null},
          response,
        );
      });

      await readListAgain(page);

      await expect(details.update).toHaveAccessibleName('Update 1 transaction');
      await expect(details.similar.getByRole('checkbox', {name: /-€8\.10/})).not.toBeChecked();
      await details.update.click();
      await expect(details.category).toContainText('Groceries');
      expect(writes).toEqual([{id: ids[0], category: 'GROCERIES', followUps: []}]);
    });

    test('Undo puts back every transaction a correction changed', async ({page, bankData}) => {
      const {ids, details} = await reviewWithSecondTicked(page, bankData);
      await details.button('Update 2 transactions').click();
      await expect(details.category).toContainText('Groceries');
      const value = details.category.getByText('Groceries');
      const places = () => Promise.all([value, details.category, details.tags].map(boxOf));
      await animationsSettled(details.root);
      const before = await places();
      const release = await holdRequests(page, UNDO_URL);
      try {
        await details.undo.click();
        await expect(details.category).toHaveAttribute('aria-disabled', 'true');
        await expect(details.undo.locator('svg')).toBeVisible();
        expect(layoutShifts(before, await places())).toEqual([]);
      } finally {
        release();
      }
      await expect(details.root.getByRole('status')).toHaveText('Change undone');
      await expect(details.category).toHaveText('UndoneChoose a category');
      expect(
        layoutShifts(
          before.slice(1),
          await Promise.all([details.category, details.tags].map(boxOf)),
        ),
      ).toEqual([]);
      await expect(details.undo).toBeHidden();
      expect(await stored(page, ids.slice(0, 3))).toEqual([
        UNCATEGORIZED,
        UNCATEGORIZED,
        UNCATEGORIZED,
      ]);
    });
  });
}

test('from scrolled details, the categories open with the chosen one in sight, scroll by finger and wheel, and Escape clears the search, then leads back', async ({
  page,
  bankData,
  browserName,
}) => {
  await page.setViewportSize({width: 390, height: 500});
  await bankData({
    accounts: [
      {
        transactions: [
          payment('2026-12-08', '-12.40', {category: 'TRAVEL', categoryStatus: 'COMPLETED'}),
        ],
      },
    ],
  });
  await page.goto('/transactions');
  await transactionList(page).rows.first().click();
  const details = transactionDetails(page);
  await animationsSettled(details.root);
  await details.category.hover();
  await page.mouse.wheel(0, 60);
  const chosen = details.root.getByRole('option', {selected: true});
  await details.category.click();
  await expect(chosen).toBeInViewport({ratio: 0.9});
  await details.button('Back').click();
  await details.category.press('Enter');
  await expect(chosen).toBeInViewport({ratio: 0.9});
  const [first, last] = [
    details.root.getByRole('option').first(),
    details.root.getByRole('option').last(),
  ];
  await animationsSettled(details.root);
  await expect(async () => {
    await scrollUnderFinger(page, await boxOf(details.root), browserName);
    expect(await isInScroller(last)).toBe(true);
  }).toPass();
  await last.hover();
  await expect(async () => {
    await page.mouse.wheel(0, -300);
    expect(await isInScroller(first)).toBe(true);
  }).toPass();
  await details.findCategory.fill('groc');
  await expectEscapeClears(details.findCategory);
  await expect(details.step).toHaveText('Category');
  await page.keyboard.press('Escape');
  await expect(details.step).toHaveText('Transaction');
  await expect(details.category).toBeFocused();
});

for (const viewport of [
  {width: 390, height: 844},
  {width: 1440, height: 700},
])
  test(`at ${viewport.width}px, Back from the review returns to the last category, in sight and focused`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize(viewport);
    await bankData({
      accounts: [
        {
          transactions: [
            payment('2026-12-08', '-12.40', {category: 'GROCERIES', categoryStatus: 'COMPLETED'}),
          ],
        },
      ],
    });
    await page.goto('/transactions');
    await transactionList(page).rows.first().click();
    const details = transactionDetails(page);
    await animationsSettled(details.root);
    const seen = await watchSteps(details.root);
    await details.category.click();
    await expect(details.step).toHaveText('Category');
    const last = details.root.getByRole('option').last();
    await last.click();
    await expect(details.step).toHaveText('Review changes');
    await details.back.click();
    await expect(last).toBeFocused();
    await animationsSettled(details.root);
    await expect(last).toBeInViewport({ratio: 0.9});
    await details.back.click();
    await expect(details.step).toHaveText('Transaction');
    await animationsSettled(details.root);
    expect(await seen()).toEqual({from: ['right', 'right', 'left', 'left'], most: 1});
  });

test('an unfinished correction survives crossing 1000 px both ways and turning the phone, and nothing is written before it is confirmed', async ({
  page,
  bankData,
}) => {
  const {ids, writes, details} = await openFirst(page, bankData);
  await chooseCategory(page, 'Groceries');
  await details.similar.getByRole('checkbox', {name: /-€6\.30/}).click();
  for (const size of [
    {width: 390, height: 844},
    {width: 844, height: 390},
    {width: 1280, height: 900},
    {width: 390, height: 844},
  ]) {
    await page.setViewportSize(size);
    await expect(details.step).toHaveText('Review changes');
    await expect(details.similar.getByRole('checkbox', {checked: true})).toHaveAccessibleName(
      /-€6\.30/,
    );
  }
  expect(writes).toEqual([]);

  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 3))).toEqual([MANUAL, UNCATEGORIZED, FOLLOWED]);
});

for (const {width, at, text} of [
  {width: 250, at: atUsualText, text: 'usual'},
  {width: 320, at: atLargeText, text: '150%'},
  {width: 390, at: atLargeText, text: '150%'},
])
  test(`at ${text} text on a ${width}px phone, the review shows the date, the categories and the similar transactions whole`, async ({
    page,
    bankData,
    browserName,
  }) => {
    await page.setViewportSize({width, height: 600});
    const {details} = await openFirst(page, bankData);
    await chooseCategory(page, 'Groceries');
    await expect(details.similar).toBeVisible();
    await expect(details.effect).toContainText('Groceries€0.00 becomes €12.40');
    await at(page, async () => {
      const texts = details.root.getByText(/^(Uncategorized|Groceries|.*\d+ Dec\w* 2026.*)$/);
      expect(await texts.count()).toBeGreaterThan(4);
      const cut = await texts.evaluateAll((parts) =>
        parts
          .filter(
            (part) =>
              part.scrollWidth > part.clientWidth + 1 &&
              getComputedStyle(part).display !== 'inline',
          )
          .map((part) => part.textContent),
      );
      expect(cut).toEqual([]);
      const broken = await details.similar.getByText('Uncategorized').evaluateAll((lines) =>
        lines.flatMap((line) =>
          [...line.childNodes].filter((words) => {
            const range = document.createRange();
            range.selectNodeContents(words);
            return words.textContent === 'Uncategorized' && range.getClientRects().length > 1;
          }),
        ),
      );
      expect(broken).toHaveLength(0);
      await expectNoHorizontalOverflow(page);
      const last = details.similar.getByRole('checkbox').last();
      await expect(async () => {
        const area = await boxOf(details.root);
        const {y} = await boxOf(details.root.locator('footer'));
        await scrollUnderFinger(page, {...area, height: y - area.y}, browserName);
        expect(await isInScroller(last)).toBe(true);
      }).toPass();
      await expect(details.update).toBeInViewport({ratio: 1});
    });
  });

test('a category chosen while offline says a connection is needed to save, and can be saved once Wisp is back online', async ({
  page,
  context,
  bankData,
}) => {
  const {ids, writes, details} = await openFirst(page, bankData);
  await context.setOffline(true);
  await chooseCategory(page, 'Groceries');
  await expect(details.button('Offline · Connect to save')).toBeDisabled();
  await expect(details.root.getByRole('status')).toHaveText(
    "You're offline. Connect to the internet to save this change.",
  );
  await expect(details.similar).toBeHidden();
  await expect(
    details.root.getByText("You're offline, so the effect on this month's spending isn't shown."),
  ).toBeVisible();
  await expect(details.button('Try again')).toHaveCount(0);
  expect(writes).toEqual([]);

  await context.setOffline(false);
  await expect(details.similar).toHaveAccessibleName('2 similar transactions');
  await details.button('Update 1 transaction').click();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 3))).toEqual([MANUAL, UNCATEGORIZED, UNCATEGORIZED]);
});

test('a correction works by keyboard alone, and closing it gives focus back to its row', async ({
  page,
  bankData,
}) => {
  await bakery(page, bankData, {});
  await page.goto('/transactions?search=bakery');
  const details = transactionDetails(page);
  const opened = row(page, '-€8.10').open;
  await opened.focus();
  await page.keyboard.press('Enter');
  await expect(details.heading(BAKERY)).toBeVisible();
  await tabTo(details.category);
  await page.keyboard.press('Enter');
  await tabTo(details.findCategory);
  await page.keyboard.type('groc');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(details.step).toHaveText('Review changes');
  await tabTo(details.similar.getByRole('checkbox', {name: /-€6\.30/}));
  await page.keyboard.press('Space');
  await tabTo(details.button('Update 2 transactions'));
  await page.keyboard.press('Enter');
  await expect(details.undo).toBeVisible();
  await details.undo.focus();
  await page.keyboard.press('Enter');
  await expect(details.undo).toBeHidden();
  await expect(details.step).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(details.root).toBeHidden();
  await expect(opened).toBeFocused();
});

test('a transaction opened by link and corrected out of the filtered list stays open with Undo, and closing it lands on the next row', async ({
  page,
  bankData,
}) => {
  const groceries = {
    category: 'GROCERIES',
    categoryStatus: 'COMPLETED',
    categorySource: 'AI',
  } as const;
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: [
          payment('2026-12-08', '-6.30', groceries),
          payment('2026-12-05', '-8.10', groceries),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(NOW);
  const filter = encodeURIComponent(JSON.stringify(['GROCERIES']));
  await page.goto(
    `/transactions?categories=${filter}&transactionId=${bankAccounts[0].transactionIds[0]}`,
  );
  const {rows} = transactionList(page);
  const details = transactionDetails(page);
  await expect(rows).toHaveCount(2);
  await chooseCategory(page, 'Eating out');
  await details.button('Update 1 transaction').click();
  await expect(rows).toHaveCount(1);
  await expect(details.category).toContainText('Eating out');
  await expect(details.undo).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details.root).toBeHidden();
  await expect(row(page, '-€8.10').open).toBeFocused();
});

test('while a correction is saving, reopening its transaction from another one shows it saving until it lands', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  const release = await holdRequests(page, correctionUrl(ids[0]));
  const update = details.button(/Saving…|Update 1 transaction/);
  try {
    await details.button('Update 2 transactions').click();
    await row(page, '-€8.10').open.click();
    await expect(details.amount).toHaveText('-€8.10');
    await row(page, '-€12.40').open.click();
    await expect(details.amount).toHaveText('-€12.40');
    await chooseCategory(page, 'Eating out');
    await expect(update).toHaveAttribute('aria-busy', 'true');
  } finally {
    release();
  }
  await expect(update).not.toHaveAttribute('aria-busy');
  expect(await stored(page, ids.slice(0, 1))).toEqual([MANUAL]);
});

test('a refused correction keeps the draft, says once that nothing changed, and saves on Try again', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await errorReply(page, correctionUrl(ids[0]), {...REFUSED, times: 1});
  await animationsSettled(details.root);
  const place = await boxOf(details.button('Update 2 transactions'));
  await details.button('Update 2 transactions').click();
  await expect(details.alert).toHaveText("Couldn't save the change. Nothing was changed.");
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await expect(details.step).toHaveText('Review changes');
  await expect(details.similar.getByRole('checkbox', {name: /-€8\.10/})).toBeChecked();
  expect(await stored(page, ids.slice(0, 2))).toEqual([UNCATEGORIZED, UNCATEGORIZED]);

  const retry = details.button('Try again');
  expect(layoutShifts(place, await boxOf(retry))).toEqual([]);
  expect(await isLineAbove(details.alert, retry)).toBe(true);
  await retry.click();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 2))).toEqual([MANUAL, FOLLOWED]);
});

const NOT_REFRESHED = "Saved. Couldn't refresh the rest.";

test('a saved correction shows as saved even when refreshing the list fails, and Try again refreshes it', async ({
  page,
  bankData,
}) => {
  const {details} = await reviewWithSecondTicked(page, bankData);
  let failing = true;
  await rateLimited(page, /\/bank-transactions\?/, {when: () => failing});
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  await expect(details.category).toContainText('Groceries');
  await expect(details.message).toHaveText(NOT_REFRESHED);
  await animationsSettled(details.root);
  expect(await pastTheCover(details.message, details.root.locator('button[data-opens]'))).toEqual(
    [],
  );
  const failed = await places(details);
  await expect(row(page, '-€8.10').line).toHaveText('Uncategorized');

  failing = false;
  await details.button('Try again').click();
  await expect(details.message).toHaveCount(0);
  expect(layoutShifts(failed, await places(details))).toEqual([]);
  await expect(row(page, '-€8.10').line).toHaveText('Groceries');
});

test('a corrected transaction opened again offers no Undo', async ({page, bankData}) => {
  const {details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  await details.close.click();
  await row(page, '-€12.40').open.click();
  await expect(details.category).toHaveText('CategoryGroceries');
  await expect(details.undo).toHaveCount(0);
});

for (const {when, bookingDate} of [
  {when: 'later this month', bookingDate: '2026-12-20'},
  {when: 'next month', bookingDate: '2027-01-05'},
])
  test(`a correction to a transaction dated ${when} asks for no days after today and shows no effect on spending`, async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {bookingDate});
    await page.goto('/transactions');
    await row(page, '-€8.10').open.click();
    const details = transactionDetails(page);
    await expect(details.amount).toHaveText('-€8.10');
    const asked: (string | null)[] = [];
    page.on('request', (request) => {
      const {pathname, searchParams} = new URL(request.url());
      if (pathname.endsWith('/breakdown'))
        asked.push(searchParams.get('period') ?? searchParams.get('from'));
    });
    await chooseCategory(page, 'Groceries');
    await expect(details.update).toBeVisible();
    await expect(details.effect).toContainText('€');
    await expect(details.effect.getByText('becomes').filter({visible: true})).toHaveCount(0);
    expect(asked.filter((from) => from && from > '2026-12-10')).toEqual([]);
  });

test("Update is ready while the month's spending loads, and stays in place when the preview arrives", async ({
  page,
  bankData,
}) => {
  const {details} = await openFirst(page, bankData);
  const release = await holdRequests(page, BREAKDOWN_URL);
  try {
    await chooseCategory(page, 'Groceries');
    await expect(details.update).toBeEnabled();
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(details.effect).toHaveCount(0);
    const place = await boxOf(details.update);
    release();
    await expect(details.effect).toBeVisible();
    expect(layoutShifts(place, await boxOf(details.update))).toEqual([]);
  } finally {
    release();
  }
});

test("when the month's spending can't load, a correction says so and still saves", async ({
  page,
  bankData,
}) => {
  const {ids, details} = await openFirst(page, bankData);
  await rateLimited(page, BREAKDOWN_URL);
  await chooseCategory(page, 'Groceries');
  await expect(
    details.root.getByText("Couldn't load this month's spending, so its effect isn't shown."),
  ).toBeVisible();
  await expect(details.effect).toHaveCount(0);
  await details.update.click();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 1))).toEqual([MANUAL]);
});

test("an older copy of the month's spending is held back until it is read again, and the review says so when that fails", async ({
  page,
  bankData,
}) => {
  const {details} = await openFirst(page, bankData);
  await chooseCategory(page, 'Groceries');
  await expect(details.effect).toContainText('€74.80 becomes €62.40');
  await details.back.click();
  await details.back.click();
  await page.clock.setFixedTime(new Date(NOW.getTime() + 60_000));

  const release = await holdRequests(page, BREAKDOWN_URL, {
    times: 1,
    then: (route) => fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429),
  });
  try {
    await chooseCategory(page, 'Groceries');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(details.update).toBeEnabled();
    await expect(details.root.getByText('€74.80')).toHaveCount(0);
  } finally {
    release();
  }
  await expect(
    details.root.getByText("Couldn't load this month's spending, so its effect isn't shown."),
  ).toBeVisible();
  await expect(details.effect).toHaveCount(0);
  await expect(details.update).toBeEnabled();

  await details.button('Try again').click();
  await expect(details.effect).toContainText('€74.80 becomes €62.40');
});

test('until the similar transactions load, a correction saves nothing, whether it is closed or they fail, and offers Try again', async ({
  page,
  bankData,
}) => {
  const {ids, writes, details} = await openFirst(page, bankData);
  const release = await holdRequests(page, impactUrl(ids[0]), {times: 1});
  try {
    await chooseCategory(page, 'Eating out');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(details.update).toHaveCount(0);
    await details.close.click();
    await expect(details.root).toBeHidden();
  } finally {
    release();
  }
  await row(page, '-€12.40').open.click();
  let failing = true;
  await errorReply(page, impactUrl(ids[0]), {
    body: {statusCode: 500, message: 'Internal server error'},
    when: () => failing,
  });
  await chooseCategory(page, 'Groceries');
  await expect(details.root.getByText("Couldn't find similar transactions")).toBeVisible();
  await expect(details.update).toHaveCount(0);
  expect(writes).toEqual([]);

  failing = false;
  await details.button('Try again').click();
  await expect(details.similar).toHaveAccessibleName('2 similar transactions');
  await expect(details.update).toHaveAccessibleName('Update 1 transaction');
});

test('a correction that sends similar transactions back to automatic categorization says so, and names how many are shown', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await openFirst(page, bankData);
  // apps/web/docs/env-boundaries.md, "E2E stack": AI categorization is off.
  await aiReply(page, impactUrl(ids[0]), (route) =>
    fulfillJson<BankTransactionCategoryImpact>(route, {
      action: 'RECHECK',
      category: null,
      total: 1234,
      transactions: ids.slice(1, 3).map((id, index) => ({
        id,
        date: '2026-12-05',
        transactionDate: null,
        bookingDate: '2026-12-05',
        displayDescription: BAKERY,
        amount: `-${index + 5}.00000000`,
        currency: 'EUR',
        amountInBaseCurrency: `-${index + 5}.00`,
        category: 'GROCERIES',
        categoryStatus: 'COMPLETED',
        categorySource: 'HISTORY',
        leftOutOfTotals: false,
        bankAccountHidden: false,
      })),
    }),
  );
  await chooseCategory(page, 'Eating out');
  await expect(details.similar).toContainText('Tick the ones the AI should categorize again.');
  await expect(details.root.getByText('Showing the newest 2 of 1,234.')).toBeVisible();
  await expect(
    details.similar.getByRole('checkbox', {name: 'The 2 shown in Groceries'}),
  ).toBeVisible();
});

test('the Merchant step lists every transaction at the merchant with its signs, loads more under a finger, and opens one', async ({
  page,
  bankData,
  browserName,
}) => {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: Array.from({length: 45}, (_, index) => ({
          ...payment(
            new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10),
            `-${index + 1}.00`,
          ),
          ...(index === 0 && {
            note: 'Half each',
            tags: [{name: 'Example trip', color: 'blue' as const}],
          }),
        })),
      },
    ],
  });
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await row(page, '-€45.00').open.click();
  const details = transactionDetails(page);
  await expect(details.merchant).toContainText('45 transactions');
  await details.merchant.click();
  await expect(details.step).toHaveText('Merchant');
  const merchant = merchantDetails(details.root);
  await expect(async () => {
    await scrollUnderFinger(page, await boxOf(details.root), browserName);
    await expect(merchant.rows).toHaveCount(45, {timeout: 1000});
  }).toPass();
  expect(new Set(await merchant.ids())).toEqual(new Set(bankAccounts[0].transactionIds));

  const first = merchant.rows.filter({hasText: '-€1.00'});
  await expect(first).toHaveAccessibleName(/note: Half each, tagged Example trip/);
  await expect(
    first.locator('[data-sign=note], [data-sign=tags]').filter({visible: true}),
  ).toHaveCount(2);
  await first.click();
  await expect(details.step).toHaveText('Transaction');
  await expect(details.amount).toHaveText('-€1.00');
});

for (const viewport of [
  {width: 1440, height: 280},
  {width: 390, height: 250},
])
  test(`in a window of ${viewport.width} by ${viewport.height} a payment's categories open at their title and search`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          transactionsFetchedThrough: '2026-12-10',
          transactions: [{...payment('2026-12-02', '-12.40'), category: 'TRAVEL'}],
        },
      ],
    });
    await page.setViewportSize(viewport);
    await page.goto('/transactions');
    await row(page, '-€12.40').open.click();
    const details = transactionDetails(page);
    await details.category.click();
    await expect(details.option('Travel')).toHaveAttribute('aria-selected', 'true');
    await nextFrames(page);
    await animationsSettled(details.root);
    await expect(details.heading('Category')).toBeFocused();
    for (const part of [details.heading('Category'), details.findCategory])
      expect(await isInScroller(part)).toBe(true);
  });
