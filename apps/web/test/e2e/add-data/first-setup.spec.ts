import type {Account} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {
  API_URL,
  addDataPage,
  expect,
  home,
  logIn,
  signupForm,
  statementImport,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {errorReply, holdRequests, loseConnection} from '../../utils/api-mocks';
import {CONNECTING_BANK, mockConnect} from '../../utils/bank-connections';
import {nextFrames} from '../../utils/bank-refresh';
import {EmailUtils} from '../../utils/email-utils';
import {boxOf, setTextSize} from '../../utils/layout';
import {camt053, statementFile} from '../../utils/statement-files';
import {countAfterToasts} from '../../utils/toasts';

const READ_ONLY = "Wisp can only read your accounts. It can't move money.";

test('a new owner signs up, confirms, imports a first statement and ends on a filled Home', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/signup');
  const email = await signupForm(page).signUp();
  await verifyEmailForm(page).heading.waitFor();
  await verifyEmailForm(page).enterCode(await EmailUtils.getVerificationCode(email));

  const {root, skip, importStatements, setup} = addDataPage(page);
  await addDataPage(page).setupArrived();
  await expect(setup).toBeFocused();
  await expect(skip).toBeVisible();
  await expect(root.getByRole('link', {name: 'Wisp home'})).toBeVisible();
  await expect(root.getByText(READ_ONLY)).toBeVisible();

  await importStatements.click();
  await expect(root.getByText('Step 1 of 3', {exact: true})).toBeVisible();
  await root.getByRole('option', {name: 'Another bank'}).click();
  await expect(root.getByText('Step 2 of 3', {exact: true})).toBeVisible();

  const files = statementImport(page);
  await files.fileInput.setInputFiles([
    statementFile(
      'statement.xml',
      camt053({
        entries: [{amount: '-12.50', day: format(new Date(), 'yyyy-MM-dd'), info: 'Example Shop'}],
      }),
    ),
  ]);
  await expect(files.checkHeading).toBeVisible();
  await expect(root.getByText('Step 3 of 3', {exact: true})).toBeVisible();
  const release = await holdRequests(page, `${API_URL}/bank-connections`);
  try {
    const setupEnded = page.waitForResponse(
      async (response) =>
        response.url() === `${API_URL}/accounts/me` &&
        response.request().method() === 'GET' &&
        ((await response.json()) as Account).setupDoneAt !== null,
    );
    await files.confirm();
    await setupEnded;
    await nextFrames(page);
    await expect(addDataPage(page).heading('Building your Home')).toBeVisible();
    await expect(root.getByText('Step 3 of 3', {exact: true})).toBeVisible();
  } finally {
    release();
  }
  await files.done.click();

  await home(page).arrived();
  await expect(home(page).spending).toBeVisible();
  await expect(home(page).emptyStateTitle).toHaveCount(0);

  await page.goto('/add-data');
  await expect(addDataPage(page).start).toBeVisible();
  await expect(skip).toHaveCount(0);
});

test.describe('an open setup', () => {
  test.use({inSetup: true});

  test('left halfway goes on with the chosen bank on another device', async ({
    page,
    browser,
    freshAccount,
  }) => {
    await page.goto('/add-data');
    const {importStatements, close, back, root} = addDataPage(page);
    await importStatements.click();
    const search = root.getByRole('combobox', {name: 'Search all banks'});
    const rabobank = root.getByRole('option', {name: 'Rabobank'});
    await errorReply(page, `${API_URL}/accounts/me`, {method: 'PATCH', times: 1});
    await search.fill('rabobank');
    await rabobank.click();
    await expect(
      page.getByText("Couldn't save your bank. Go back to choose it again."),
    ).toBeVisible();
    await back.click();
    await search.fill('rabobank');
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/accounts/me') && response.request().method() === 'PATCH',
    );
    await rabobank.click();
    expect((await saved).status()).toBe(200);
    await close.click();
    await home(page).arrived();
    await expect(page.getByRole('button', {name: 'Add your Rabobank file'})).toBeVisible();

    const other = await browser.newContext();
    try {
      const phone = await other.newPage();
      await phone.setViewportSize({width: 390, height: 844});
      await logIn(phone.request, freshAccount);
      await phone.goto('/');
      await phone.getByRole('button', {name: 'Other ways to add data'}).click();
      const there = addDataPage(phone);
      await expect(there.setup).toBeVisible();
      const goesOn = there.root.getByRole('button', {name: /^Continue: add your Rabobank file/});
      await expect(goesOn).toContainText('See how to get it from Rabobank');
      const imports = await holdRequests(phone, `${API_URL}/bank-imports`);
      try {
        await phone.clock.install();
        await phone.goto('/add-data');
        await expect(goesOn).toBeDisabled();
        const {y: connectAt} = await boxOf(there.connect);
        await phone.clock.fastForward(5000);
        await nextFrames(phone);
        await expect(goesOn).toBeDisabled();
        expect((await boxOf(there.connect)).y).toBeCloseTo(connectAt, 0);
      } finally {
        imports();
      }
      await expect(there.importStatements).toBeVisible();

      const list = `${API_URL}/bank-imports`;
      const lost = await loseConnection(phone, list);
      await phone.goto('/add-data');
      const {y: connectStands} = await boxOf(there.connect);
      const listFailed = there.root
        .getByRole('alert')
        .filter({hasText: "Couldn't load your imports"});
      await expect(async () => {
        await phone.clock.fastForward(5000);
        await expect(listFailed).toBeVisible({timeout: 200});
      }).toPass();
      await expect(goesOn).toBeDisabled();
      expect((await boxOf(there.connect)).y).toBeCloseTo(connectStands, 0);
      await lost.dispose();
      await there.root.getByRole('button', {name: 'Try again'}).click();
      await goesOn.click();
      await expect(there.heading('Get your file from Rabobank')).toBeVisible();
      await there.close.click();

      await phone.getByRole('button', {name: 'Add your Rabobank file'}).click();
      await expect(there.heading('Get your file from Rabobank')).toBeVisible();
    } finally {
      await other.close();
    }
  });

  test('skipped stays skipped, and Home offers one reminder that can be taken back', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.goto('/add-data');
    const reminder = page.getByRole('button', {name: 'Remind me in 3 days'});
    const undo = page.getByRole('button', {name: 'Undo', exact: true});
    const {skip, setup, start} = addDataPage(page);
    const failed = page.getByText("Couldn't save that you skipped setup. You may see it again.");
    await errorReply(page, `${API_URL}/accounts/me`, {method: 'PATCH', times: 1});
    await skip.click();
    await home(page).arrived();
    await expect(failed).toBeVisible();
    expect(await countAfterToasts(page, failed)).toBe(1);
    await expect(reminder).toHaveCount(0);

    await page.goto('/add-data');
    await loseConnection(page, `${API_URL}/accounts/me`, {method: 'PATCH', times: 1});
    await skip.click();
    await home(page).arrived();
    await expect(
      page.getByText("Can't reach Wisp, so your change wasn't confirmed."),
    ).toBeVisible();
    await expect(failed).toHaveCount(0);

    await page.setViewportSize({width: 390, height: 844});
    await setTextSize(page, '150%');
    await page.goto('/add-data');
    const saved = await holdRequests(page, `${API_URL}/accounts/me`, {method: 'PATCH'});
    try {
      await skip.press('Enter');
      await expect.poll(() => saved.held.length).toBe(1);
      await expect(setup).toBeVisible();
      await expect(start).toHaveCount(0);
    } finally {
      saved();
    }
    await home(page).arrived();
    await expect(home(page).emptyStateTitle).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Home', level: 1})).toBeFocused();

    const {x, width} = await boxOf(reminder);
    expect(x + width / 2).toBeCloseTo(195, 0);
    const {y: listAt} = await boxOf(home(page).outline);

    await errorReply(page, `${API_URL}/accounts/me/add-data-reminder`, {times: 1});
    await reminder.click();
    await expect(page.getByRole('alert')).toContainText("Couldn't set the reminder. Try again.");

    await reminder.click();
    const day = format(addDays(new Date(), 3), 'd MMMM');
    const asked = page.getByRole('status').filter({hasText: `You get one email on ${day}.`});
    await expect(asked).toBeVisible();
    await expect(reminder).toHaveCount(0);
    expect((await boxOf(home(page).outline)).y).toBeCloseTo(listAt, 0);
    await page.reload();
    await expect(asked).toBeVisible();

    await undo.click();
    await expect(reminder).toBeVisible();
    await expect(undo).toHaveCount(0);

    await page.goto('/add-data');
    await expect(addDataPage(page).start).toBeVisible();
  });

  test('a way or a page opened after Skip stays open, and the setup is over', async ({
    page,
    freshAccount: _account,
  }) => {
    const {root, skip, setup, start, importStatements} = addDataPage(page);
    const skipSlowly = async (open: () => Promise<void>) => {
      const saved = await holdRequests(page, `${API_URL}/accounts/me`, {method: 'PATCH'});
      const answered = page.waitForResponse(
        (response) =>
          response.url() === `${API_URL}/accounts/me` && response.request().method() === 'PATCH',
      );
      await skip.click();
      await expect.poll(() => saved.held.length).toBe(1);
      await open();
      saved();
      expect((await answered).status()).toBe(200);
      await nextFrames(page);
    };

    await page.goto('/add-data');
    await skipSlowly(() => root.getByRole('button', {name: 'What happens with your data'}).click());
    await expect(page.getByRole('dialog', {name: 'What happens with your data'})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(setup).toBeVisible();

    await skipSlowly(() => importStatements.click());
    await expect(root.getByRole('option', {name: 'Another bank'})).toBeVisible();

    await page.goto('/add-data');
    await expect(start).toBeVisible();
  });

  test('a cancelled bank goes back into the setup, and a connected one ends it on Home', async ({
    page,
    baseURL,
    bankData,
  }) => {
    let result = 'cancelled';
    await mockConnect(page, baseURL, () => result, bankData);
    await page.goto('/add-data');
    const {root, connect, close, heading, start} = addDataPage(page);
    const chooseBank = async () => {
      await connect.click();
      await root.getByRole('option', {name: CONNECTING_BANK.name}).click();
      await root.getByRole('button', {name: `Continue to ${CONNECTING_BANK.name}`}).click();
    };
    await chooseBank();
    await expect(heading(`You didn't finish at ${CONNECTING_BANK.name}`)).toBeVisible();

    result = 'connected';
    await root.getByRole('button', {name: 'Try again'}).click();
    await expect(heading(`${CONNECTING_BANK.name} connected`)).toBeVisible();
    await root.getByRole('button', {name: 'Go to Home'}).or(close).first().click();
    await home(page).arrived();

    const account = (await (await page.request.get(`${API_URL}/accounts/me`)).json()) as Account;
    expect(account.setupDoneAt).not.toBeNull();
    await page.goto('/add-data');
    await expect(start).toBeVisible();
  });
});
