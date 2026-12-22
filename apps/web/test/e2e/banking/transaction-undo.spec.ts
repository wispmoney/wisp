import type {Page} from '@playwright/test';
import type {BankTransactionOwnTransferUpdate} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {errorReply, holdRequests, rateLimited} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  isInScroller,
  layoutShifts,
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
import {chooseCategory, openBankDetails, setOwnTransfer} from '../../utils/transaction-details';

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

for (const {outcome, prepare, text} of [
  {
    outcome: 'that it left alone a transaction changed since',
    prepare: (page: Page, second: string) =>
      page.request.patch(`${API_URL}/bank-transactions/${second}/own-transfer`, {
        headers: APP_ORIGIN_HEADERS,
        data: {override: 'MARKED'} satisfies BankTransactionOwnTransferUpdate,
      }),
    text: 'Undone, except 1 transaction that changed since.',
  },
  {
    outcome: "that the change can't be undone any more",
    prepare: (page: Page) => errorReply(page, UNDO_URL, EXPIRED),
    text: "This change can't be undone any more.",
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
    await details.undo.click();
    const both = `${text} Couldn't refresh the rest.`;
    await expect(details.message).toHaveText(both);
    await expect(details.root.getByRole('status')).toHaveText(both);
    await expect(details.undo).toBeHidden();
    await atLargeText(page, async () =>
      expect(await messageFit(details)).toEqual({sideways: 0, coversName: false}),
    );

    failing = false;
    await details.button('Try again').click();
    await expect(details.message).toHaveText(text);
    await expect(details.root.getByRole('status')).toHaveText(text);
    await expect(details.button('Try again')).toBeHidden();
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
    await details.button('Update 2 transactions').click();
    await expect(details.category).toContainText('Groceries');
    await openBankDetails(page);
    await animationsSettled(details.root);
    await wheelDown(page, await boxOf(details.root));
    await expect
      .poll(() => details.button('Mark as own transfer').evaluate(isInScroller))
      .toBe(true);
    await expect.poll(() => details.title.evaluate(isInScroller)).toBe(false);
    const place = await places(details);
    await errorReply(page, UNDO_URL, EXPIRED);
    await errorReply(page, UNDO_URL, {...REFUSED, times: 1});
    await details.undo.click();
    await expect(details.message).toHaveText("Couldn't undo the change.");
    await expect(details.root.getByRole('status')).toHaveText("Couldn't undo the change.");
    expect(await details.message.evaluate(isInScroller)).toBe(true);
    expect(layoutShifts(place, await places(details))).toEqual([]);

    await details.undo.click();
    await expect(details.message).toHaveText("This change can't be undone any more.");
    expect(await details.message.evaluate(isInScroller)).toBe(true);
    await expect(details.undo).toBeHidden();
    expect(layoutShifts(place.slice(1), (await places(details, details.close)).slice(1))).toEqual(
      [],
    );
    await expect(details.category).toContainText('Groceries');
    expect(await stored(page, ids.slice(0, 2))).toEqual([MANUAL, FOLLOWED]);

    await details.button('Mark as own transfer').focus();
    const underMessage: boolean[] = [];
    for (const field of [details.bankDetails, details.inTotals, details.note, details.tags]) {
      while (!(await field.evaluate((element) => element.matches(':focus'))))
        await page.keyboard.press('Shift+Tab');
      underMessage.push(await field.evaluate(isUnderMessage));
    }
    expect(underMessage).toEqual([false, false, false, false]);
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
  await expect(details.category).toContainText('Choose category');
  expect(await stored(page, ids.slice(0, 2))).toEqual([UNCATEGORIZED, UNCATEGORIZED]);
});

test('Undo refused after the transaction was marked as an own transfer says so in the details', async ({
  page,
  bankData,
}) => {
  const {details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  await setOwnTransfer(page, 'Mark as');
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
      const retry = details.button("Couldn't save · Try again");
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
