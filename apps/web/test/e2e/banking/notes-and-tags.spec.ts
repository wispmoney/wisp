import type {Locator, Page} from '@playwright/test';
import {TAG_NAME_MAX_LENGTH, type TagWithCount} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  animationsSettled,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectTheme,
  layoutShifts,
  storeTheme,
} from '../../utils/layout';
import {overSettings, settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';
import {openTransactionFilter} from '../../utils/transaction-filters';

const PAYMENTS = [
  {name: 'Example Bakery', amount: '12.00', day: '2026-09-20'},
  {name: 'Example Hotel', amount: '240.00', day: '2026-10-10'},
  {name: 'Example Railways', amount: '60.50', day: '2026-10-11'},
  {name: 'Example Museum', amount: '18.00', day: '2026-10-12'},
];

/** A one-statement camt.053 file with the payments above and a closing balance. */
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
      `<Svcr><FinInstnId><BIC>ABNANL2A</BIC></FinInstnId></Svcr></Acct>` +
      // A closing balance, so Insights has a history to show.
      `<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1000.00</Amt>` +
      `<CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-10-31</Dt></Dt></Bal>${entries}</Stmt>` +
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

test.describe('notes and tags', () => {
  test('adds a note, tags rows from the bulk bar and from details, filters by a tag with its total after a reload, renames and recolours a tag in Settings, merges it into another, and opens a tag total from Insights', async ({
    page,
    freshAccount: _account,
  }) => {
    // One journey against the real API: several saves, a reload and Settings.
    test.slow();
    await importPayments(page);
    // The note is written on a phone, where a line under its label would make the row taller.
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/transactions');

    await rowButton(page, 'Example Hotel').click();
    const details = page.getByTestId('bank-transaction-inspector');
    const note = details.getByRole('textbox', {name: 'Note'});
    const noteRow = note.locator('xpath=ancestor::div[contains(@class, "border-b")][1]');
    const rowHeight = () => noteRow.evaluate((row) => row.getBoundingClientRect().height);
    await animationsSettled(details);
    await note.fill('Two nights');
    const typedHeight = await rowHeight();
    // The save state sits inside the box, so the label beside it doesn't move and the row keeps its height.
    const label = details.getByText('Note', {exact: true});
    const before = await label.boundingBox();
    await note.blur();
    await expect(noteRow.getByRole('status')).toHaveText('Saved');
    expect(layoutShifts(before, await label.boundingBox())).toEqual([]);
    expect(layoutShifts(typedHeight, await rowHeight())).toEqual([]);
    await expectAccessible(page);
    await details.getByRole('button', {name: 'Close transaction details'}).click();
    await page.setViewportSize({width: 1440, height: 900});
    await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/with a note/);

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

    await rowButton(page, 'Example Museum').click();
    await details.getByRole('button', {name: 'Add tag'}).click();
    await page.getByPlaceholder('Search or create a tag…').fill('Italy');
    await page.getByRole('option', {name: 'Create "Italy"'}).click();
    await expect(details.getByRole('button', {name: 'Remove tag Italy'})).toBeVisible();
    await page.keyboard.press('Escape');
    await details.getByRole('button', {name: 'Close transaction details'}).click();
    await expect(rowButton(page, 'Example Museum')).toHaveAccessibleName(/tagged Italy/);
    await rowButton(page, 'Example Bakery').click();
    await details.getByRole('button', {name: 'Add tag'}).click();
    await page.getByRole('option', {name: 'Italy', exact: true}).click();
    await expect(details.getByRole('button', {name: 'Remove tag Italy'})).toBeVisible();
    await page.keyboard.press('Escape');
    await details.getByRole('button', {name: 'Close transaction details'}).click();
    await expect(rowButton(page, 'Example Bakery')).toHaveAccessibleName(/tagged Italy/);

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
    const settings = settingsDialog(page);
    const edit = settings.getByRole('region', {name: 'Edit tag'});
    const colour = (label: string) => edit.getByRole('radio', {name: label});
    await settings.getByRole('button', {name: /^Italy/}).click();
    await expect(colour('Orange')).toBeChecked();
    await edit.getByRole('button', {name: 'Cancel'}).click();
    await expect(edit).toBeHidden();
    const tag = settings.getByRole('button', {name: /^Rome trip/});
    await expect(tag).toContainText('2 transactions');
    await tag.click();
    await expect(colour('Blue')).toBeChecked();
    await expectAccessible(page);
    const name = edit.getByRole('textbox', {name: 'Name'});
    await name.fill('Rome 2026');
    await colour('Teal').click();
    await page.route('**/tags/*', (route) =>
      route.request().method() === 'PATCH' ? route.fulfill({status: 500}) : route.fallback(),
    );
    await edit.getByRole('button', {name: 'Save'}).click();
    await expect(edit.getByRole('alert')).toHaveText("Couldn't save the tag. Try again.");
    expect(await countAfterToasts(page, page.getByText("Couldn't save the tag. Try again."))).toBe(
      1,
    );
    await expect(name).toHaveValue('Rome 2026');
    await page.unroute('**/tags/*');
    // A save keeps running when its form is closed, and the tag opened again waits for it.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/tags/*', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      await held;
      return route.fallback();
    });
    await edit.getByRole('button', {name: 'Save'}).click();
    try {
      await edit.getByRole('button', {name: 'Close'}).click();
      await expect(edit).toBeHidden();
      await tag.click();
      await expect(edit.getByRole('button', {name: 'Saving…'})).toBeDisabled();
    } finally {
      release();
    }
    await expect(edit.getByRole('button', {name: 'Save'})).toBeEnabled();
    await expect(name).toHaveValue('Rome 2026');
    await expect(colour('Teal')).toBeChecked();
    await edit.getByRole('button', {name: 'Cancel'}).click();
    await expect(edit).toBeHidden();
    await page.unroute('**/tags/*');
    const renamed = settings.getByRole('button', {name: /^Rome 2026/});
    await expect(renamed).toContainText('2 transactions');
    await expect(renamed).toBeFocused();
    await renamed.click();
    await expect(colour('Teal')).toBeChecked();
    await edit.getByRole('button', {name: 'Cancel'}).click();

    // Only what changed in the form is sent, so a rename made elsewhere while it is open stays.
    const renameElsewhere = async (name: string) => {
      const tags = (await (await page.request.get(`${API_URL}/tags`)).json()) as TagWithCount[];
      const id = tags.find((tag) => tag.name.startsWith('Rome 2026'))!.id;
      const response = await page.request.patch(`${API_URL}/tags/${id}`, {
        data: {name},
        headers: APP_ORIGIN_HEADERS,
      });
      expect(response.ok()).toBe(true);
    };
    await renamed.click();
    await renameElsewhere('Rome 2026 trip');
    // Coming back to the tab reads the tags again, and the open form sees the new name.
    const reread = page.waitForResponse(
      (response) => response.request().method() === 'GET' && response.url().endsWith('/tags'),
    );
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await reread;
    await colour('Blue').click();
    await edit.getByRole('button', {name: 'Save'}).click();
    await expect(edit).toBeHidden();
    await expect(settings.getByRole('button', {name: /^Rome 2026 trip/})).toBeVisible();
    await renameElsewhere('Rome 2026');

    await page.goBack();
    await expect(chips.getByRole('button', {name: 'Remove filter: Rome 2026'})).toBeVisible();
    await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/tagged Rome 2026/);

    await page.goto('/settings/tags');
    await settings.getByRole('button', {name: /^Rome 2026/}).click();
    await edit.getByRole('button', {name: 'Merge into another tag'}).click();
    const dialog = settings.getByRole('region', {name: 'Merge tag'});
    const confirm = dialog.getByRole('button', {name: 'Merge tag', exact: true});
    await confirm.click();
    await expect(dialog.getByRole('alert')).toHaveText('Choose a tag.');
    await dialog.getByRole('combobox', {name: 'Merge into'}).click();
    await expect(page.getByRole('option', {name: 'Italy'})).toBeVisible();
    await expect(page.getByRole('option', {name: 'Rome 2026'})).toBeHidden();
    await page.route('**/bank-transactions/totals*', (route) => route.fulfill({status: 500}));
    await page.getByRole('option', {name: 'Italy'}).click();
    // The count's request is retried three times before it fails.
    const countFailure = dialog.getByRole('alert').filter({hasText: "Couldn't count"});
    await expect(countFailure).toBeVisible({timeout: 15_000});
    await expect(confirm).toBeEnabled();
    const result = dialog.getByTestId('merge-result');
    await expect(result).toContainText('Italy');
    await expect(result).not.toContainText('transaction');
    await page.unroute('**/bank-transactions/totals*');
    await countFailure.getByRole('button', {name: 'Try again'}).click();
    await expect(countFailure).toBeHidden();
    await expect(result).toContainText('4 transactions');
    await expect(dialog.getByText('Rome 2026 will be deleted.')).toBeVisible();
    await expectAccessible(page);
    await page.route('**/tags/*/merge', (route) => route.fulfill({status: 500}));
    await confirm.click();
    await expect(dialog.getByRole('alert')).toHaveText("Couldn't merge the tags. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't merge the tags. Try again.")),
    ).toBe(1);
    await page.unroute('**/tags/*/merge');
    // A merge keeps running when its form is closed, and the tag opened again waits for it.
    let finishMerge!: () => void;
    const mergeHeld = new Promise<void>((resolve) => (finishMerge = resolve));
    await page.route('**/tags/*/merge', async (route) => {
      await mergeHeld;
      return route.fallback();
    });
    await confirm.click();
    try {
      await settings.getByRole('button', {name: 'Back to Tags'}).click();
      await expect(dialog).toBeHidden();
      await settings.getByRole('button', {name: /^Rome 2026/}).click();
      await expect(edit.getByRole('button', {name: 'Merge into another tag'})).toBeDisabled();
      await expect(edit.getByRole('button', {name: 'Delete tag'})).toBeDisabled();
      await expect(edit.getByRole('button', {name: 'Save', exact: true})).toBeDisabled();
    } finally {
      finishMerge();
    }
    await expect(page.getByText('Merged Rome 2026 into Italy')).toBeVisible();
    await page.unroute('**/tags/*/merge');
    await expect(edit).toBeHidden();
    await expect(settings.getByRole('button', {name: /^Italy/})).toContainText('4 transactions');
    await expect(settings.getByRole('button', {name: /^Rome 2026/})).toBeHidden();
    await settings.getByRole('button', {name: /^Italy/}).click();
    await expect(edit.getByRole('button', {name: 'Merge into another tag'})).toHaveCount(0);
    await edit.getByRole('button', {name: 'Delete tag'}).click();
    const confirmation = overSettings(page);
    await expect(confirmation.getByRole('heading', {name: 'Delete tag'})).toBeVisible();
    await expect(confirmation).toContainText(
      'Delete Italy? It will be removed from 4 transactions.',
    );
    await page.route(`${API_URL}/tags/*`, (route) =>
      route.request().method() === 'DELETE' ? route.fulfill({status: 500}) : route.fallback(),
    );
    await page.getByTestId('delete-tag-confirm').click();
    await expect(confirmation.getByRole('alert')).toHaveText("Couldn't delete the tag. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't delete the tag. Try again.")),
    ).toBe(1);
    await page.unroute(`${API_URL}/tags/*`);
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(edit).toBeVisible();
    await edit.getByRole('button', {name: 'Cancel'}).click();
    await expect(edit).toBeHidden();

    await page.goto('/insights?period=2026-10&by=tag');
    const tagged = page.getByRole('region', {name: 'By tag'}).getByRole('listitem');
    await expect(tagged).toHaveCount(1);
    // The row rounds the €318.50 its transactions add up to.
    await expect(tagged).toContainText(/^Italy100%€319/);
    const tagList = await page.request.get(`${API_URL}/tags`);
    const italy = ((await tagList.json()) as {id: string; name: string}[]).find(
      (each) => each.name === 'Italy',
    );
    const listRequest = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname.endsWith('/bank-transactions') &&
        new URL(request.url()).searchParams.has('filter[tagIds][]'),
    );
    await tagged.getByRole('link').click();
    const sent = new URL((await listRequest).url()).searchParams;
    expect(sent.getAll('filter[tagIds][]')).toEqual([italy?.id]);
    expect(sent.get('filter[date][from]')).toBe('2026-10-01');
    // The last day the imported file covers.
    expect(sent.get('filter[date][to]')).toBe('2026-10-12');
    await expect(chips.getByRole('button', {name: 'Remove filter: Italy'})).toBeVisible();
    await expect.poll(() => textOf(totals)).toContain('Spent €318.50');
    const payments = page.getByRole('button', {name: /^Example .*tagged Italy/});
    await expect(payments).toHaveCount(3);
    expect(await payments.evaluateAll((rows) => rows.map((row) => row.textContent ?? ''))).toEqual([
      expect.stringContaining('Example Museum'),
      expect.stringContaining('Example Railways'),
      expect.stringContaining('Example Hotel'),
    ]);
  });

  test('creates a tag in Settings with a name and a colour, and keeps the form open when the save fails or the name is taken', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.goto('/settings/tags');
    const settings = settingsDialog(page);
    await expect(
      settings.getByText('No tags yet. Create one here or from a transaction.'),
    ).toBeVisible();
    const newTag = settings.getByRole('button', {name: 'New tag', exact: true});
    const form = settings.getByRole('region', {name: 'New tag', exact: true});
    const name = form.getByRole('textbox', {name: 'Name'});
    const create = form.getByRole('button', {name: 'Create tag', exact: true});
    await newTag.click();
    await expect(name).toBeFocused();
    // The first of the tag colours is free.
    await expect(form.getByRole('radio', {name: 'Blue'})).toBeChecked();
    await create.click();
    await expect(form.getByRole('alert')).toHaveText('Enter a name.');
    await expectAccessible(page);

    await name.fill('Example trip');
    await form.getByRole('radio', {name: 'Teal'}).click();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`${API_URL}/tags`, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await held;
      return route.fulfill({status: 500, json: {message: 'Example failure'}});
    });
    await create.click();
    try {
      await expect(form.getByRole('button', {name: 'Creating…'})).toBeDisabled();
      await expect(name).toBeDisabled();
    } finally {
      release();
    }
    await expect(form.getByRole('alert')).toHaveText("Couldn't create the tag. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't create the tag. Try again.")),
    ).toBe(1);
    await expect(name).toHaveValue('Example trip');
    await page.unroute(`${API_URL}/tags`);
    await create.click();
    await expect(form).toBeHidden();
    await expect(newTag).toBeFocused();
    const tag = settings.getByRole('button', {name: /^Example trip/});
    await expect(tag).toContainText('0 transactions');
    await tag.click();
    const edit = settings.getByRole('region', {name: 'Edit tag'});
    await expect(edit.getByRole('radio', {name: 'Teal'})).toBeChecked();
    await edit.getByRole('button', {name: 'Delete tag'}).click();
    await expect(overSettings(page)).toContainText('Delete Example trip? No transactions have it.');
    await page.keyboard.press('Escape');
    await edit.getByRole('button', {name: 'Cancel'}).click();

    await newTag.click();
    await name.fill('example TRIP');
    await create.click();
    await expect(form.getByRole('alert')).toHaveText('You already have a tag with this name.');
    await form.getByRole('button', {name: 'Cancel'}).click();
    await expect(form).toBeHidden();
    await expect(settings.getByRole('listitem').filter({hasText: 'transactions'})).toHaveCount(1);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`adds a tag from a row's sheet on a 320 px phone in ${colorScheme} without sideways scroll`, async ({
      page,
      freshAccount: _account,
    }) => {
      await importPayments(page);
      const longest = 'W'.repeat(TAG_NAME_MAX_LENGTH);
      const created = await page.request.post(`${API_URL}/tags`, {
        data: {name: longest},
        headers: APP_ORIGIN_HEADERS,
      });
      expect(created.status()).toBe(201);
      const trip = await page.request.post(`${API_URL}/tags`, {
        data: {name: 'Example trip'},
        headers: APP_ORIGIN_HEADERS,
      });
      expect(trip.status()).toBe(201);
      await storeTheme(page, colorScheme);
      await page.setViewportSize({width: 320, height: 640});
      await page.goto('/transactions');
      await expectTheme(page, colorScheme);

      await rowButton(page, 'Example Railways').click();
      const sheet = page.getByTestId('bank-transaction-inspector');
      await sheet
        .getByRole('textbox', {name: 'Note'})
        .fill(
          'Return ticket for the Example Conference, second class, booked with a long reference',
        );
      const addTag = sheet.getByRole('button', {name: 'Add tag'});
      await addTag.click();
      const picker = page.getByTestId('add-tag-sheet');
      await expect(picker.getByRole('heading', {name: 'Tags'})).toBeVisible();
      await animationsSettled(picker);
      await expectOnCard(picker);
      const search = picker.getByPlaceholder('Search or create a tag…');
      await expect(search).not.toBeFocused();
      const longestOption = picker.getByRole('option', {name: longest, exact: true});
      await expect(longestOption).toBeVisible();
      const optionFits = (option: Locator) =>
        option.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return element.scrollWidth <= element.clientWidth && box.right <= 320;
        });
      expect(await optionFits(longestOption)).toBe(true);

      await search.fill('A rather long tag name for work');
      await picker.getByRole('option', {name: /^Create/}).click();
      const newTag = picker.getByRole('option', {
        name: 'A rather long tag name for work',
        exact: true,
      });
      await expect(newTag).toBeVisible();
      expect(await optionFits(newTag)).toBe(true);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      let firstSave = true;
      await page.route('**/bank-transactions/*/tags', async (route) => {
        if (firstSave) {
          firstSave = false;
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
        await route.continue();
      });
      await longestOption.click();
      await picker.getByRole('option', {name: 'Example trip', exact: true}).click();
      await picker.getByRole('button', {name: 'Done'}).click();
      await expect(picker).toBeHidden();
      await expect(addTag).toBeFocused();
      const tags = sheet.getByTestId('transaction-tags');
      await expect(tags.getByRole('button', {name: /^Remove tag/})).toHaveCount(3);
      for (const name of ['A rather long tag name for work', longest, 'Example trip']) {
        await expect(tags.getByRole('button', {name: `Remove tag ${name}`})).toBeVisible();
      }
      await expectNoHorizontalOverflow(page);
      const box = await tags.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(320);
      const value = await sheet
        .getByTestId('transaction-account')
        .getByRole('definition')
        .boundingBox();
      const dot = await tags.locator('li').first().locator('[aria-hidden]').first().boundingBox();
      expect(Math.abs(dot!.x - value!.x), "a tag's dot lines up with the values").toBeLessThan(1);

      await addTag.click();
      await expect(picker).toBeVisible();
      await animationsSettled(picker);
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
      await expect(sheet).toBeVisible();
      await sheet.getByRole('button', {name: 'Close transaction details'}).click();
      await expect(sheet).toBeHidden();
      await expect(rowButton(page, 'Example Railways')).toHaveAccessibleName(
        /with a note, tagged A rather long tag name for work/,
      );
      const marks = page.getByTestId('ledger-row-marks').filter({visible: true});
      await expect(marks).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
    });
  }
});
