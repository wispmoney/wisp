import type {Page} from '@playwright/test';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {test as base, expect, paymentDetails} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {noteFromAnotherDevice, recordNoteSaves, savedNote} from '../../utils/notes';
import {countAfterToasts, setToastsPaused, toasts} from '../../utils/toasts';
import {detail, openSeries} from '../../utils/upcoming';

const HOTEL = 'Example Hotel';

const test = base.extend<{hotel: string}>({
  hotel: async ({page, bankData}, provide) => {
    const {bankAccounts} = await bankData(
      fetchedThrough(
        '2026-10-12',
        payments(
          HOTEL,
          'TRAVEL',
          onDay(['2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05'], 10).map(
            (date) => [date, '-240.00'],
          ),
          {tags: [{name: 'Italy', color: 'orange'}]},
        ),
      ),
    );
    await page.clock.setFixedTime(new Date('2026-10-12T12:00:00+02:00'));
    await page.goto('/upcoming');
    await openSeries(page, HOTEL);
    await provide(bankAccounts[0].transactionIds[0]);
  },
});

function hotelPayment(page: Page) {
  const {root, note, back} = paymentDetails(page);
  return {
    root,
    note,
    open: () =>
      detail(page)
        .getByRole('list', {name: `Payments to ${HOTEL}`})
        .getByRole('link')
        .first()
        .click(),
    close: async () => {
      await back.click();
      await expect(note).toBeHidden();
    },
  };
}

test.describe('a payment’s note', () => {
  test('shows a note written on another device in the open details, and closing leaves it', async ({
    page,
    hotel,
  }) => {
    const {root, note, open, close} = hotelPayment(page);
    const noteSaves = recordNoteSaves(page, hotel);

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
    const {note, open, close} = hotelPayment(page);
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
    const {root, note, open, close} = hotelPayment(page);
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
    const {note, open, close} = hotelPayment(page);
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
    const {root, note, open} = hotelPayment(page);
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
    await expect(toasts(page)).toContainText(HOTEL);
    expect(await countAfterToasts(page, failure)).toBe(1);
    await expect(note).toHaveValue('Two nights');

    await page.unroute(url);
    await setToastsPaused(page, true);
    await note.focus();
    await note.blur();
    await expect(root.getByRole('status').getByText('Saved')).toBeVisible();
    await expect(failure).toBeHidden();
    expect(await savedNote(page, hotel)).toBe('Two nights');
  });
});
