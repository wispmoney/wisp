import type {Page} from '@playwright/test';
import type {BankTransaction, BankTransactionNoteUpdate} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  test as base,
  expect,
  transactionDetails,
  transactionRow,
} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {countAfterToasts} from '../../utils/toasts';

const test = base.extend<{hotel: string}>({
  hotel: async ({page, bankData}, provide) => {
    const {bankAccounts} = await bankData({
      accounts: [
        {
          iban: 'NL91ABNA0417164300',
          transactionsFetchedThrough: '2026-10-12',
          transactions: [
            {
              amount: '-240.00',
              bookingDate: '2026-10-10',
              description: 'Example Hotel',
              tags: [{name: 'Italy', color: 'orange'}],
            },
          ],
        },
      ],
    });
    await page.goto('/transactions');
    await expect(transactionRow(page, 'Example Hotel').open).toBeVisible();
    await provide(bankAccounts[0].transactionIds[0]);
  },
});

async function savedNote(page: Page, id: string) {
  const reply = await page.request.get(`${API_URL}/bank-transactions/${id}`);
  return ((await reply.json()) as BankTransaction).note;
}

async function noteFromAnotherDevice(page: Page, id: string, note: string) {
  const reply = await page.request.patch(`${API_URL}/bank-transactions/${id}/note`, {
    headers: APP_ORIGIN_HEADERS,
    data: {note} satisfies BankTransactionNoteUpdate,
  });
  expect(reply.ok()).toBe(true);
}

function hotelDetails(page: Page) {
  const {root, note, close} = transactionDetails(page);
  return {
    root,
    note,
    open: () => transactionRow(page, 'Example Hotel').open.click(),
    close: async () => {
      await close.click();
      await expect(root).toBeHidden();
    },
  };
}

test.describe('a transaction note', () => {
  test('shows a note written on another device in the open details, and closing leaves it', async ({
    page,
    hotel,
  }) => {
    const {root, note, open, close} = hotelDetails(page);
    const noteSaves: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().endsWith(`/${hotel}/note`))
        noteSaves.push(request.postDataJSON());
    });

    await noteFromAnotherDevice(page, hotel, 'Two nights');
    await open();
    await expect(note).toHaveValue('Two nights');
    await close();
    expect(noteSaves).toEqual([]);
    expect(await savedNote(page, hotel)).toBe('Two nights');

    await open();
    await note.fill('Three nights');
    await note.blur();
    await expect(root.getByRole('status').getByText('Saved')).toBeVisible();
    await noteFromAnotherDevice(page, hotel, 'Four nights');
    await root.getByRole('button', {name: 'Remove tag Italy'}).click();
    await expect(note).toHaveValue('Four nights');
    await close();
    expect(noteSaves).toEqual([{note: 'Three nights'}]);
    expect(await savedNote(page, hotel)).toBe('Four nights');
  });

  test('keeps a typed note when the saved one arrives while typing, and saves it', async ({
    page,
    hotel,
  }) => {
    const {note, open, close} = hotelDetails(page);
    await noteFromAnotherDevice(page, hotel, 'Two nights');
    const url = `**/bank-transactions/${hotel}`;
    const releaseRead = await holdRequests(page, url);
    const arrived = page.waitForResponse(url);
    try {
      await open();
      await note.fill('Three nights');
    } finally {
      releaseRead();
    }
    await (await arrived).finished();
    await expect(note).toHaveValue('Three nights');
    await close();
    await expect.poll(() => savedNote(page, hotel)).toBe('Three nights');
  });

  test('keeps showing the saved note when a read from before the save arrives after it', async ({
    page,
    hotel,
  }) => {
    const {root, note, open, close} = hotelDetails(page);
    const url = `**/bank-transactions/${hotel}`;
    const releaseRead = await holdRequests(page, url, {serverFirst: true});
    const arrived = page.waitForResponse(url);
    try {
      await open();
      await expect.poll(() => releaseRead.held.length).toBe(1);
      await note.fill('Two nights');
      await note.blur();
      await expect(root.getByRole('status').getByText('Saved')).toBeVisible();
    } finally {
      releaseRead();
    }
    await (await arrived).finished();
    await close();
    await open();
    await expect(note).toHaveValue('Two nights');
  });

  test('follows the saved note after an edit is typed and undone', async ({page, hotel}) => {
    const {note, open, close} = hotelDetails(page);
    await noteFromAnotherDevice(page, hotel, 'Two nights');
    const releaseRead = await holdRequests(page, `**/bank-transactions/${hotel}`);
    try {
      await open();
      await note.fill('T');
      await note.fill('');
    } finally {
      releaseRead();
    }
    await expect(note).toHaveValue('Two nights');
    await close();
    expect(await savedNote(page, hotel)).toBe('Two nights');
  });

  test('keeps a typed note while its save runs and after it fails, and saves it on a second try', async ({
    page,
    hotel,
  }) => {
    const {root, note, open} = hotelDetails(page);
    const url = `**/bank-transactions/${hotel}/note`;
    const releaseSave = await holdRequests(page, url, {then: (route) => fulfillError(route, 500)});
    await open();
    await note.fill('Two nights');
    try {
      await note.blur();
      await expect.poll(() => releaseSave.held.length).toBe(1);
      await note.focus();
      await note.blur();
      await expect(note).toHaveValue('Two nights');
    } finally {
      releaseSave();
    }
    const failure = page.getByText("Couldn't save the note. Try again.");
    await expect(failure).toBeVisible();
    expect(await countAfterToasts(page, failure)).toBe(1);
    await expect(note).toHaveValue('Two nights');

    await page.unroute(url);
    await note.focus();
    await note.blur();
    await expect(root.getByRole('status').getByText('Saved')).toBeVisible();
    expect(await savedNote(page, hotel)).toBe('Two nights');
  });
});
