import type {Page} from '@playwright/test';
import type {BankTransactionOwnTransferUpdate} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {recordAnnouncements} from '../../utils/accessibility';
import {errorReply, holdRequests, rateLimited} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {tabTo} from '../../utils/keyboard';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  isInScroller,
  layoutShifts,
  scrollPlace,
  wheelDown,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {
  BAKERY,
  type Details,
  FOLLOWED,
  LIST_URL,
  MANUAL,
  REFUSED,
  UNCATEGORIZED,
  UNDO_URL,
  correctionUrl,
  messageFit,
  openFirst,
  places,
  reviewWithSecondTicked,
  stored,
} from '../../utils/transaction-correction';
import {chooseCategory, openBankDetails, setInTotals} from '../../utils/transaction-details';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', viewport: {width: 1280, height: 900}});

const isUnderMessage = (element: Element) => {
  const box = element.getBoundingClientRect();
  return !element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 4));
};

const EXPIRED = {
  status: 410,
  body: {statusCode: 410, code: 'undo_expired', message: 'Gone'},
};

test('a correction made while Undo is still reading the transaction back stays', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  const release = await holdRequests(page, `**/bank-transactions/${ids[0]}`, {serverFirst: true});
  const readBack = page.waitForResponse((response) =>
    response.url().endsWith(`/bank-transactions/${ids[0]}`),
  );
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') sent.push(request.url());
  });
  try {
    await details.undo.click();
    await expect(details.root.getByRole('status')).toHaveText('Change undone');
    await expect.poll(() => release.held.length).toBe(1);
    await chooseCategory(page, 'Eating out');
    await details.update.click();
    await expect(details.button(/Saving…/)).toHaveAttribute('aria-busy', 'true');
    await expect(details.root.getByRole('status').filter({hasText: 'Saving…'})).toHaveCount(1);
    for (const tick of await details.similar.getByRole('checkbox').all())
      await expect(tick).toBeDisabled();
    expect(await stored(page, ids.slice(0, 1))).toEqual([UNCATEGORIZED]);
    expect(sent).toEqual([]);
  } finally {
    release();
  }
  await (await readBack).finished();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 2))).toEqual([
    {category: 'EATING_OUT', source: 'MANUAL'},
    UNCATEGORIZED,
  ]);
  expect(await details.category.textContent()).toContain('Eating out');
});

for (const {outcome, prepare, text, afterRefresh, category} of [
  {
    outcome: 'that the change is undone',
    prepare: () => Promise.resolve(),
    text: 'Undone.',
    afterRefresh: {message: [], announced: 'Change undone'},
    category: 'Choose a category',
  },
  {
    outcome: 'that it left alone a transaction changed since',
    prepare: (page: Page, second: string) =>
      page.request.patch(`${API_URL}/bank-transactions/${second}/own-transfer`, {
        headers: APP_ORIGIN_HEADERS,
        data: {override: 'MARKED'} satisfies BankTransactionOwnTransferUpdate,
      }),
    text: 'Undone, except 1 transaction that changed since.',
    afterRefresh: {
      message: ['Undone, except 1 transaction that changed since.'],
      announced: 'Undone, except 1 transaction that changed since.',
    },
    category: 'Choose a category',
  },
  {
    outcome: "that the change can't be undone any more",
    prepare: (page: Page) => errorReply(page, UNDO_URL, EXPIRED),
    text: "This change can't be undone any more.",
    afterRefresh: {
      message: ["This change can't be undone any more."],
      announced: "This change can't be undone any more.",
    },
    category: 'Groceries',
  },
])
  test(`Undo says ${outcome}, also while the list can't be refreshed, and Try again refreshes it`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 320, height: 700});
    const {ids, details} = await reviewWithSecondTicked(page, bankData);
    let failing = true;
    await rateLimited(page, LIST_URL, {when: () => failing});
    await details.button('Update 2 transactions').click();
    await expect(details.message).toHaveText("Saved. Couldn't refresh the rest.");
    await prepare(page, ids[1]);
    const announced = await recordAnnouncements(details.root.getByRole('status'));
    await details.undo.click();
    const both = `${text} Couldn't refresh the rest.`;
    await expect(details.message).toHaveText(both);
    expect((await announced())[0]).toBe('Undoing…');
    await expect(details.root.getByRole('status')).toHaveText(both);
    await expect(details.undo).toBeHidden();
    await atLargeText(page, async () =>
      expect(await messageFit(details)).toEqual({sideways: 0, coversName: false}),
    );

    failing = false;
    await details.button('Try again').click();
    await expect(details.button('Try again')).toBeHidden();
    await expect(details.message).toHaveText(afterRefresh.message);
    await expect(details.root.getByRole('status')).toHaveText(afterRefresh.announced);
    await expect(details.category).toContainText(category);
  });

for (const viewport of [
  {width: 390, height: 844},
  {width: 1440, height: 900},
])
  test(`with the details scrolled to the end at ${viewport.width} px, an Undo that failed says so in view and can be tried again, and one whose hour has passed says it can't be undone any more`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize(viewport);
    const {ids, details} = await reviewWithSecondTicked(page, bankData);
    await rateLimited(page, LIST_URL);
    await details.button('Update 2 transactions').click();
    await expect(details.category).toContainText('Groceries');
    await openBankDetails(page);
    await animationsSettled(details.root);
    await wheelDown(page, await boxOf(details.root));
    await expect.poll(() => isInScroller(details.root.getByRole('definition').last())).toBe(true);
    await expect.poll(() => isInScroller(details.title)).toBe(false);
    await expect(async () => {
      const wheeled = await places(details);
      await nextFrames(page);
      expect(layoutShifts(wheeled, await places(details))).toEqual([]);
    }).toPass();
    const place = await places(details);
    await errorReply(page, UNDO_URL, EXPIRED);
    await errorReply(page, UNDO_URL, {...REFUSED, times: 1});
    await details.undo.click();
    const failed = "Couldn't undo the change. Couldn't refresh the rest.";
    await expect(details.message).toHaveText(failed);
    await expect(details.root.getByRole('status')).toHaveText(failed);
    expect(await isInScroller(details.message)).toBe(true);
    expect(layoutShifts(place, await places(details))).toEqual([]);

    await details.undo.click();
    await expect(details.message).toHaveText(
      "This change can't be undone any more. Couldn't refresh the rest.",
    );
    expect(await isInScroller(details.message)).toBe(true);
    await expect(details.undo).toBeHidden();
    expect(layoutShifts(place.slice(1), (await places(details, details.close)).slice(1))).toEqual(
      [],
    );
    await expect(details.category).toContainText('Groceries');
    expect(await stored(page, ids.slice(0, 2))).toEqual([MANUAL, FOLLOWED]);

    const {scrolled} = await scrollPlace(details.message);
    await details.close.focus();
    await tabTo(details.button('Try again'));
    expect((await scrollPlace(details.message)).scrolled).toBe(scrolled);

    await details.bankDetails.focus();
    const underMessage: boolean[] = [];
    for (const field of [details.inTotals, details.note, details.tags]) {
      await tabTo(field, 'Shift+Tab');
      underMessage.push(await field.evaluate(isUnderMessage));
    }
    expect(underMessage).toEqual([false, false, false]);
  });

for (const {name, url, press, message} of [
  {
    name: 'a correction',
    url: '**/bank-transactions/*/category',
    press: ({button}: Details) => button('Update 2 transactions').click(),
    message: "Couldn't save the change. Nothing was changed.",
  },
  {
    name: 'an Undo',
    url: UNDO_URL,
    press: async ({button, undo}: Details) => {
      await button('Update 2 transactions').click();
      await undo.click();
    },
    message: "Couldn't undo the change.",
  },
])
  test(`${name} refused after its details closed says so once, naming the transaction`, async ({
    page,
    bankData,
  }) => {
    const {details} = await reviewWithSecondTicked(page, bankData);
    const release = await holdRequests(page, url, {then: (route) => route.fulfill({status: 422})});
    try {
      await press(details);
      await expect.poll(() => release.held.length).toBe(1);
      await details.close.click();
      await expect(details.root).toBeHidden();
    } finally {
      release();
    }
    await expect(toasts(page)).toHaveText(`${message}${BAKERY}`);
  });

test('when only the answer to Undo is lost, Wisp says it is unsure, and Undo again finds the change undone', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  const release = await holdRequests(page, UNDO_URL, {
    serverFirst: true,
    times: 1,
    then: (route) => route.abort('internetdisconnected'),
  });
  try {
    await details.undo.click();
    await expect.poll(() => release.held.length).toBe(1);
    await expect(details.root.getByRole('status')).toHaveText('Undoing…');
  } finally {
    release();
  }
  await expect(details.message).toHaveText("Couldn't confirm the undo. Press Undo again.");
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await page.context().setOffline(true);
  await expect(details.message).toHaveText('Connect to the internet to undo.');
  await page.context().setOffline(false);
  await expect(details.message).toHaveText("Couldn't confirm the undo. Press Undo again.");
  await details.undo.click();
  await expect(details.root.getByRole('status')).toHaveText('Change undone');
  await expect(details.category).toContainText('Choose a category');
  expect(await stored(page, ids.slice(0, 2))).toEqual([UNCATEGORIZED, UNCATEGORIZED]);
});

test('Undo refused after the transaction was marked as an own transfer says so in the details', async ({
  page,
  bankData,
}) => {
  const {details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  await setInTotals(page, 'Own transfer');
  await expect(details.field('Type')).toContainText('Own transfer');
  await errorReply(page, UNDO_URL, REFUSED);
  await details.undo.click();
  await expect(details.message).toHaveText("Couldn't undo the change.");
});

for (const category of ['Entertainment', 'Housing and utilities'])
  test(`at 150% text on a 320 px phone, a refused change to ${category} and a refused Undo keep every control in place and the name whole`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 320, height: 700});
    const {ids, details} = await openFirst(page, bankData);
    await errorReply(page, correctionUrl(ids[0]), {...REFUSED, times: 1});
    await errorReply(page, UNDO_URL, REFUSED);
    await rateLimited(page, LIST_URL);
    await chooseCategory(page, category);
    await atLargeText(page, async () => {
      const update = await boxOf(details.update);
      await details.update.click();
      const retry = details.button('Try again');
      await expect(retry).toBeVisible();
      expect(layoutShifts(update, await boxOf(retry))).toEqual([]);

      await retry.click();
      await expect(details.category).toContainText(category);
      await animationsSettled(details.root);
      await expect(details.message).toHaveText("Saved. Couldn't refresh the rest.");
      expect(await messageFit(details)).toEqual({sideways: 0, coversName: false});
      const before = await places(details);
      await details.undo.click();
      await expect(details.message).toHaveText(
        "Couldn't undo the change. Couldn't refresh the rest.",
      );
      expect(await messageFit(details)).toEqual({sideways: 0, coversName: false});
      expect(layoutShifts(before, await places(details))).toEqual([]);
      const name = details.category.getByText(category);
      expect(
        await name.evaluate((element) => element.scrollWidth - element.clientWidth),
      ).toBeLessThanOrEqual(0);
    });
  });
