import type {Page, Request, Route} from '@playwright/test';
import type {BankImportError, BankImportList} from '@wisp/contracts';

import {API_URL, expect, statementImport, test} from '../../fixtures';
import {errorReply, fulfillJson, loseReplies} from '../../utils/api-mocks';
import {holdUploads, sentForm} from '../../utils/file-import';
import {boxOf, layoutShifts, pageScrollSettled, pageScroller} from '../../utils/layout';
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
const cutOff = (route: Route) => route.fulfill({status: 201, body: '{"id":'});
const accountBusy = (route: Route) =>
  fulfillJson<BankImportError>(
    route,
    {statusCode: 409, message: 'Busy', code: 'account_busy', file: null},
    409,
  );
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

  test('while an import may have gone through, the check says so in one place through every try, and Try again finds out by sending the same import', async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, STATEMENTS);
    await loseReplies(page, `${API_URL}/bank-imports`, {method: 'POST', arrives: false, times: 2});
    const sent = new Set<string>();
    page.on('request', (request) => {
      if (request.url() === `${API_URL}/bank-imports` && request.method() === 'POST')
        sent.add(importIdOf(request));
    });
    const files = await openCheck(page);
    await page.setViewportSize({width: 320, height: 640});
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'));
    await pageScroller(page).evaluate((card) => card.scrollTo(0, card.scrollHeight));
    await pageScrollSettled(page);
    const atRest = await boxOf(files.importButton);
    await files.confirm();

    const failure =
      'The connection was lost. The import may have gone through. Try again to find out.';
    await expect(files.alert).toHaveText(failure);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    const again = files.sheet.getByRole('button', {name: 'Try again'});
    const place = await boxOf(again);
    expect(place.y).toBe(atRest.y);

    const {release} = await holdUploads(page, accountBusy);
    try {
      await again.click();
      await expect(files.importing).toBeFocused();
      expect(layoutShifts(place, await boxOf(files.importing))).toEqual([]);
    } finally {
      release();
    }
    await expect(files.alert).toHaveText(failure);
    expect(layoutShifts(place, await boxOf(again))).toEqual([]);
    await again.click();
    await expect(files.sheet.getByRole('heading', {name: 'Statements imported'})).toBeVisible();
    expect(sent.size).toBe(1);
  });

  for (const [name, reply] of [
    ['was lost', connectionLost],
    ['broke off halfway', cutOff],
    ["came from a proxy that couldn't wait", proxyGaveUp],
  ] as const)
    test(`an import that arrived while its reply ${name} is sent again under its id, saved once and shown under the typed name`, async ({
      page,
      freshAccount: _account,
    }) => {
      const files = await openCheck(page);
      await files.foundAccounts.getByRole('textbox').fill('Example household account');
      const sent = await importWithLostReply(page, reply);

      await expect(files.sheet.getByRole('heading', {name: 'Statements imported'})).toBeVisible();
      await expect(files.wentTo).toContainText('Example household account');
      expect(sent.map(importIdOf)).toEqual([importIdOf(sent[0]), importIdOf(sent[0])]);
      const saved = await page.request.get(`${API_URL}/bank-imports`);
      expect(((await saved.json()) as BankImportList).imports).toHaveLength(1);
    });

  const REFUSED_UNREAD = {statusCode: 422, message: 'Not read', file: null};
  for (const [name, reply] of [
    ['a proxy that refuses it', {status: 413}],
    [
      'a reading that ran out of time',
      {status: 422, body: {...REFUSED_UNREAD, code: 'parse_timeout'}},
    ],
    ['a reading that broke off', {status: 422, body: {...REFUSED_UNREAD, code: 'parse_failed'}}],
  ] as const)
    test(`after a lost reply, ${name} on the second try proves nothing: the check and the typed name stay, and Try again shows the import that arrived`, async ({
      page,
      freshAccount: _account,
    }) => {
      const files = await openCheck(page);
      const name = files.foundAccounts.getByRole('textbox');
      await name.fill('Example household account');
      const url = `${API_URL}/bank-imports`;
      await errorReply(page, url, {method: 'POST', times: 1, ...reply});
      await loseReplies(page, url, {method: 'POST', times: 1});
      await files.confirm();

      await expect(files.alert).toHaveText(
        'The connection was lost. The import may have gone through. Try again to find out.',
      );
      await expect(files.checkHeading).toBeVisible();
      await expect(name).toHaveValue('Example household account');
      await files.sheet.getByRole('button', {name: 'Try again'}).click();
      await expect(files.sheet.getByRole('heading', {name: 'Statements imported'})).toBeVisible();
      const saved = await page.request.get(url);
      expect(((await saved.json()) as BankImportList).imports).toHaveLength(1);
    });
});
