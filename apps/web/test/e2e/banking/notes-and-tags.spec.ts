import type {Locator, Page} from '@playwright/test';

import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {openTransactionFilter} from '../../utils/transaction-filters';

const PAYMENTS = [
  {name: 'Example Hotel', amount: '240.00', day: '2026-10-10'},
  {name: 'Example Railways', amount: '60.50', day: '2026-10-11'},
  {name: 'Example Museum', amount: '18.00', day: '2026-10-12'},
];

/** A one-statement camt.053 file with the payments above. */
function statement() {
  const entries = PAYMENTS.map(
    ({name, amount, day}, index) =>
      `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts>` +
      `<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt>` +
      `<AcctSvcrRef>EXAMPLE${index}</AcctSvcrRef>` +
      `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>` +
      `<AddtlNtryInf>${name}</AddtlNtryInf></Ntry>`,
  ).join('');
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>` +
      `<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-10-31T00:00:00</CreDtTm></GrpHdr>` +
      `<Stmt><Id>EXAMPLE-STMT</Id><Acct><Id><IBAN>NL91ABNA0417164300</IBAN></Id><Ccy>EUR</Ccy>` +
      `<Svcr><FinInstnId><BIC>ABNANL2A</BIC></FinInstnId></Svcr></Acct>${entries}</Stmt>` +
      `</BkToCstmrStmt></Document>`,
  );
}

async function importPayments(page: Page) {
  const response = await page.request.post(`${API_URL}/bank-imports`, {
    multipart: {
      files: {name: 'statement.xml', mimeType: 'application/xml', buffer: statement()},
    },
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(201);
}

const textOf = (locator: Locator) =>
  locator.evaluate((element: HTMLElement) => element.innerText.replace(/\s+/g, ' ').trim());
const rowButton = (page: Page, name: string) =>
  page.getByRole('button', {name: new RegExp(`^${name} `)});
const pageScrollsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test.describe('notes and tags', () => {
  test('adds a note, tags two rows from the bulk bar, filters by the tag with its total after a reload, and renames the tag in Settings', async ({
    page,
    freshAccount: _account,
  }) => {
    // One journey against the real API: several saves, a reload and Settings.
    test.slow();
    await importPayments(page);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');

    await rowButton(page, 'Example Hotel').click();
    const details = page.getByTestId('bank-transaction-inspector');
    const note = details.getByRole('textbox', {name: 'Note'});
    await note.fill('Two nights, shared with Example Friend');
    await note.blur();
    await expect(details.getByRole('status').filter({hasText: 'Saved'})).toBeVisible();
    await expectAccessible(page);
    await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/with a note/);
    await details.getByRole('button', {name: 'Close transaction details'}).click();

    await page.getByRole('checkbox', {name: 'Select Example Hotel'}).click();
    await page.getByRole('checkbox', {name: 'Select Example Railways'}).click();
    const bar = page.getByRole('toolbar', {name: 'Selected transactions'});
    await expect(bar).toContainText('2 selected');
    await bar.getByRole('button', {name: 'Tag'}).click();
    await page.getByPlaceholder('Search or create a tag…').fill('Rome trip');
    await expectAccessible(page);
    await page.getByRole('option', {name: 'Create "Rome trip"'}).click();
    await expect(page.getByText('Tagged 2 with Rome trip')).toBeVisible();
    await expect(bar).toBeHidden();
    await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/tagged Rome trip/);
    await expect(rowButton(page, 'Example Railways')).toHaveAccessibleName(/tagged Rome trip/);
    await expect(rowButton(page, 'Example Museum')).not.toHaveAccessibleName(/tagged/);
    await rowButton(page, 'Example Hotel').getByTestId('ledger-row-tags').hover();
    await expect(page.getByRole('tooltip')).toHaveText('Rome trip');
    await page.mouse.move(0, 0);

    const panel = await openTransactionFilter(page, 'Tags');
    await panel.getByRole('option', {name: /Rome trip/}).click();
    await page.keyboard.press('Escape');
    const chips = page.getByTestId('bank-transaction-filter-chips');
    await expect(chips.getByRole('button', {name: 'Remove filter: Rome trip'})).toBeVisible();
    const totals = page.getByTestId('bank-transactions-summary-strip');
    await expect.poll(() => textOf(totals)).toContain('Spent €300.50');
    await expect(rowButton(page, 'Example Museum')).toBeHidden();
    await expectAccessible(page);

    await page.reload();
    await expect(chips.getByRole('button', {name: 'Remove filter: Rome trip'})).toBeVisible();
    await expect.poll(() => textOf(totals)).toContain('Spent €300.50');
    await expect(rowButton(page, 'Example Hotel')).toBeVisible();
    await expect(rowButton(page, 'Example Railways')).toBeVisible();
    await expect(rowButton(page, 'Example Museum')).toBeHidden();

    await page.goto('/settings/tags');
    const tag = page.getByRole('button', {name: 'Edit Rome trip'});
    await expect(tag).toContainText('2 transactions');
    await tag.click();
    const name = page.getByRole('textbox', {name: 'Name'});
    await name.fill('Rome 2026');
    await page.getByRole('button', {name: 'Save'}).click();
    await expect(page.getByRole('button', {name: 'Edit Rome 2026'})).toContainText(
      '2 transactions',
    );

    await page.goBack();
    await expect(chips.getByRole('button', {name: 'Remove filter: Rome 2026'})).toBeVisible();
    await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/tagged Rome 2026/);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`adds a tag from a row's sheet on a 320 px phone in ${colorScheme} without sideways scroll`, async ({
      page,
      freshAccount: _account,
    }) => {
      await importPayments(page);
      await page.emulateMedia({colorScheme});
      await page.setViewportSize({width: 320, height: 640});
      await page.goto('/transactions');

      await rowButton(page, 'Example Railways').click();
      const sheet = page.getByTestId('bank-transaction-inspector');
      await sheet
        .getByRole('textbox', {name: 'Note'})
        .fill(
          'Return ticket for the Example Conference, second class, booked with a long reference',
        );
      await sheet.getByRole('button', {name: 'Add tag'}).click();
      await page
        .getByPlaceholder('Search or create a tag…')
        .fill('A rather long tag name for work');
      await page.getByRole('option', {name: /^Create/}).click();
      const tags = sheet.getByTestId('transaction-tags');
      await expect(
        tags.getByRole('button', {name: 'Remove tag A rather long tag name for work'}),
      ).toBeVisible();
      expect(await pageScrollsSideways(page)).toBe(false);
      await expectAccessible(page);
      const box = await tags.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(320);

      await page.keyboard.press('Escape');
      await expect(page.getByPlaceholder('Search or create a tag…')).toBeHidden();
      await sheet.getByRole('button', {name: 'Close transaction details'}).click();
      await expect(sheet).toBeHidden();
      await expect(rowButton(page, 'Example Railways')).toHaveAccessibleName(
        /with a note, tagged A rather long tag name for work/,
      );
      const marks = page.getByTestId('ledger-row-marks').filter({visible: true});
      await expect(marks).toHaveCount(1);
      expect(await pageScrollsSideways(page)).toBe(false);
    });
  }
});
