import type {Page, Request, Route} from '@playwright/test';
import type {BankImportList} from '@wisp/contracts';

import {API_URL, expect, statementImport, test} from '../../fixtures';
import {errorReply, loseReplies} from '../../utils/api-mocks';
import {holdUploads, sentForm} from '../../utils/file-import';
import {boxOf} from '../../utils/layout';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const STATEMENTS = ['march', 'april'].map((name, index) =>
  statementFile(
    `statement-${name}.xml`,
    camt053({entries: [{amount: '-12.50', day: `2026-0${index + 3}-02`, info: 'Example Shop'}]}),
  ),
);

async function openCheck(page: Page) {
  await page.goto('/add-data?step=file');
  const files = statementImport(page);
  await files.fileInput.setInputFiles(STATEMENTS);
  await expect(files.checkHeading).toBeFocused();
  return files;
}

const connectionLost = (route: Route) => route.abort('internetdisconnected');
const proxyGaveUp = (route: Route) => route.fulfill({status: 502, body: 'Bad gateway'});
const importIdOf = (request: Request) => sentForm(request).fields.importId;

async function importWithLostReply(page: Page, reply = connectionLost) {
  const {release, uploads} = await holdUploads(page, reply);
  try {
    await statementImport(page).confirm();
    await expect.poll(() => release.held.length).toBe(1);
    await importStatements(page.request, STATEMENTS, importIdOf(release.held[0]));
  } finally {
    release();
  }
  return uploads;
}

test.describe('imports whose reply is lost', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('a connection lost before the files arrive keeps Check before you import for another try, with the button in one place, also when the same files were imported earlier', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await importStatements(page.request, STATEMENTS);
    await loseReplies(page, `${API_URL}/bank-imports`, {method: 'POST', arrives: false, times: 1});
    const files = await openCheck(page);
    await files.confirm();

    const failure =
      "Couldn't import these files. The connection was lost. The account names are still here. Try again in a moment.";
    await expect(files.alert).toHaveText(failure);
    await expect(files.sheet.getByText(/^No response · \d/)).toBeVisible();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    const again = files.sheet.getByRole('button', {name: 'Try again'});
    const place = await boxOf(again);

    const {release} = await holdUploads(page, connectionLost);
    try {
      await again.click();
      await expect(files.importing).toBeFocused();
      expect(await boxOf(files.importing)).toEqual(place);
    } finally {
      release();
    }
    await expect(files.alert).toHaveText(failure);
    expect(await boxOf(again)).toEqual(place);
    await again.click();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
  });

  for (const [name, reply] of [
    ['was lost', connectionLost],
    ["came from a proxy that couldn't wait", proxyGaveUp],
  ] as const)
    test(`an import that arrived while its reply ${name} shows its summary under the typed name, and is sent once`, async ({
      page,
      freshAccount: _account,
    }) => {
      const files = await openCheck(page);
      await files.foundAccounts.getByRole('textbox').fill('Example household account');
      const sent = await importWithLostReply(page, reply);

      await expect(files.sheet.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
      await expect(files.wentTo).toContainText('Example household account');
      expect(sent).toHaveLength(1);
    });

  test('when the imports cannot be read after a lost reply, Try again shows the import that arrived and saves no second one', async ({
    page,
    freshAccount: _account,
  }) => {
    const files = await openCheck(page);
    await errorReply(page, `${API_URL}/bank-imports`, {method: 'GET', times: 1});
    const sent = await importWithLostReply(page);

    await expect(files.alert).toHaveText(
      'The connection was lost. The import may have gone through. The account names are still here. Try again to find out.',
    );
    await files.sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
    expect(sent.map(importIdOf)).toEqual([importIdOf(sent[0]), importIdOf(sent[0])]);
    const saved = await page.request.get(`${API_URL}/bank-imports`);
    expect(((await saved.json()) as BankImportList).imports).toHaveLength(1);
  });
});
