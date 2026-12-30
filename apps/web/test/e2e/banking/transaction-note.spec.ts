import {test as base, expect, transactionDetails, transactionRow} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {noteFromAnotherDevice, recordNoteSaves, savedNote} from '../../utils/notes';

const HOTEL = 'Example Hotel';

const test = base.extend<{hotel: string}>({
  hotel: async ({page, bankData}, provide) => {
    const {bankAccounts} = await bankData({
      accounts: [
        {
          transactionsFetchedThrough: '2026-10-12',
          transactions: [{amount: '-240.00', bookingDate: '2026-10-10', description: HOTEL}],
        },
      ],
    });
    await page.goto('/transactions');
    await expect(transactionRow(page, HOTEL).open).toBeVisible();
    await provide(bankAccounts[0].transactionIds[0]);
  },
});

test('a note written on another device shows in the open details, and closing leaves it', async ({
  page,
  hotel,
}) => {
  const {root, note, noteText, button, close} = transactionDetails(page);
  const noteSaves = recordNoteSaves(page, hotel);
  await noteFromAnotherDevice(page, hotel, 'Two nights');
  await transactionRow(page, HOTEL).open.click();
  await expect(note).toHaveText('NoteTwo nights');
  await note.click();
  await expect(noteText).toHaveValue('Two nights');
  await expect(button('Save note')).toBeDisabled();
  await close.click();
  await expect(root).toBeHidden();
  expect(noteSaves).toEqual([]);
  expect(await savedNote(page, hotel)).toBe('Two nights');
});

for (const {what, typed, shown} of [
  {what: 'keeps the typed note', typed: ['Three nights'], shown: 'Three nights'},
  {what: 'follows the saved note once the edit is undone', typed: ['T', ''], shown: 'Two nights'},
])
  test(`a note edited while its transaction loads ${what}`, async ({page, hotel}) => {
    const {note, noteText} = transactionDetails(page);
    await noteFromAnotherDevice(page, hotel, 'Two nights');
    const url = `**/bank-transactions/${hotel}`;
    const releaseRead = await holdRequests(page, url);
    const arrived = page.waitForResponse(url);
    try {
      await transactionRow(page, HOTEL).open.click();
      await note.click();
      for (const text of typed) await noteText.fill(text);
    } finally {
      releaseRead();
    }
    await (await arrived).finished();
    await expect(noteText).toHaveValue(shown);
  });

test('the saved note stays when a read from before the save arrives after it', async ({
  page,
  hotel,
}) => {
  const {root, note, noteText, button, close} = transactionDetails(page);
  const releaseRead = await holdRequests(page, `**/bank-transactions/${hotel}`, {
    serverFirst: true,
  });
  try {
    await transactionRow(page, HOTEL).open.click();
    await expect.poll(() => releaseRead.held.length).toBe(1);
    await note.click();
    await noteText.fill('Two nights');
    await button('Save note').click();
    await expect(note).toHaveText('NoteTwo nights');
  } finally {
    releaseRead();
  }
  await close.click();
  await expect(root).toBeHidden();
  await transactionRow(page, HOTEL).open.click();
  await expect(note).toHaveText('NoteTwo nights');
});
