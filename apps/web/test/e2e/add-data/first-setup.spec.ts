import type {Browser, Page} from '@playwright/test';
import type {Account, BankTransactionReviewCounts} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {
  API_URL,
  addDataPage,
  expect,
  home,
  logIn,
  loginForm,
  signupForm,
  statementImport,
  test,
  toDo,
  verifyEmailForm,
} from '../../fixtures';
import {
  EMPTY_REVIEW_COUNTS,
  aiReply,
  errorReply,
  fulfillJson,
  holdRequests,
  loseConnection,
  rateLimited,
  stackSetting,
} from '../../utils/api-mocks';
import {CONNECTING_BANK, mockConnect} from '../../utils/bank-connections';
import {nextFrames} from '../../utils/bank-refresh';
import {LONG_EMAIL, expectLongEmailFits} from '../../utils/broken-words';
import {skipClock} from '../../utils/clock';
import {EmailUtils} from '../../utils/email-utils';
import {atLargeText, boxOf, linesOf, outside, setTextSize} from '../../utils/layout';
import {camt053, statementFile} from '../../utils/statement-files';
import {countAfterToasts} from '../../utils/toasts';
import {authenticatorCode, turnOnThroughApi} from '../../utils/two-factor';

test('a new owner signs up, confirms, imports a first statement and ends on a filled Home', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/signup');
  const email = await signupForm(page).signUp();
  await verifyEmailForm(page).heading.waitFor();
  await verifyEmailForm(page).enterCode(await EmailUtils.getVerificationCode(email));

  const {root, skip, connect, importStatements, setup} = addDataPage(page);
  await addDataPage(page).setupArrived();
  await expect(setup).toBeFocused();
  await expect(skip).toBeVisible();
  await expect(root.getByRole('link', {name: 'Wisp home'})).toBeVisible();
  await expect(connect).toContainText('New transactions arrive by themselves');
  expect((await boxOf(connect)).height).toBeCloseTo((await boxOf(importStatements)).height, 0);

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
    await expect(page.getByText("Can't reach Wisp, so the change may not be saved.")).toBeVisible();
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

    await errorReply(page, `${API_URL}/accounts/me/add-data-reminder`, {times: 1});
    await reminder.click();
    await expect(page.getByRole('alert')).toContainText("Couldn't set the reminder. Try again.");

    await reminder.click();
    const day = format(addDays(new Date(), 3), 'd MMMM');
    const asked = page.getByRole('status').filter({hasText: `You get one email on ${day}.`});
    await expect(asked).toBeVisible();
    await expect(reminder).toHaveCount(0);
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

  test('before any data, "What happens with your data" opens the AI switch and the export in Settings in a new tab, and AI stays off once turned off', async ({
    page,
    freshAccount: _account,
  }) => {
    const {root, setup} = addDataPage(page);
    await page.goto('/add-data');
    await root.getByRole('button', {name: 'What happens with your data'}).click();
    const sheet = page.getByRole('dialog', {name: 'What happens with your data'});
    const openSettings = async (sentence: string, link: string) => {
      const opened = page.waitForEvent('popup');
      await sheet
        .getByRole('definition')
        .filter({hasText: sentence})
        .getByRole('link', {name: link})
        .click();
      return opened;
    };

    const data = await openSettings('export your data', 'Settings');
    await expect(data).toHaveURL(/\/settings\/data$/);
    await expect(data.getByRole('button', {name: 'Export all data'})).toBeVisible();
    await data.close();

    const preferences = await openSettings('turn categorizing off', 'Preferences');
    await expect(preferences).toHaveURL(/\/settings\/preferences$/);
    const aiSwitch = preferences.getByRole('switch', {name: /Categorize with AI/});
    await expect(aiSwitch).toBeChecked();
    await aiSwitch.click();
    await expect(aiSwitch).toHaveAccessibleDescription(/^Off\./);
    await preferences.reload();
    await expect(aiSwitch).not.toBeChecked();
    await preferences.close();

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(setup).toBeVisible();
  });

  test('a cancelled bank goes back into the setup, and a connected one ends it on Home', async ({
    page,
    baseURL,
    bankData,
  }) => {
    let result = 'cancelled';
    const day = format(addDays(new Date(), 1), 'yyyy-MM-dd');
    await aiReply(page, '**/bank-transactions/review-counts', (route) =>
      fulfillJson<BankTransactionReviewCounts>(route, {
        ...EMPTY_REVIEW_COUNTS,
        uncategorized: 1,
        uncategorizedNewestAt: new Date().toISOString(),
        waiting: 1,
        waitingUntil: day,
        waitingLast: day,
      }),
    );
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
    await expect(toDo(page).button).toHaveAccessibleName('To do, 2 open');

    const account = (await (await page.request.get(`${API_URL}/accounts/me`)).json()) as Account;
    expect(account.setupDoneAt).not.toBeNull();
    await page.goto('/add-data');
    await expect(start).toBeVisible();
  });

  test.describe('on a phone', () => {
    test.use({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});

    const COMPUTER_LINK = `${API_URL}/accounts/me/computer-link`;
    const linkButton = (page: Page) =>
      addDataPage(page).root.getByRole('button', {name: 'Email me a link for my computer'});

    async function onComputer(browser: Browser, visit: (computer: Page) => Promise<void>) {
      const context = await browser.newContext({viewport: {width: 1280, height: 800}});
      try {
        await visit(await context.newPage());
      } finally {
        await context.close();
      }
    }

    test('a bank that gives the file on its website only leads with a link by email, then with the file once that is sent, and the link opens that step on a computer after logging in', async ({
      page,
      browser,
      freshAccount,
    }) => {
      await page.clock.install();
      await setTextSize(page, '150%');
      await page.goto('/add-data?step=file&bank=rabobank');
      const {root, heading} = addDataPage(page);
      const chooseFile = root.getByRole('button', {name: 'Choose file'});
      const link = chooseFile.locator('xpath=preceding-sibling::button');
      const places = async () => {
        const above = await boxOf(link.locator('xpath=preceding-sibling::*[1]'));
        const [first, second] = [await boxOf(link), await boxOf(chooseFile)];
        return {
          line: first.y - above.y,
          heights: [first.height, second.height],
          below: second.y - first.y,
          middles: [first, second].map(({x, width}) => Math.round(x + width / 2)),
        };
      };
      await expect(linkButton(page)).toBeVisible();
      const atFirst = await places();
      const standsStill = async (linkLook: string, fileLook: string) => {
        await expect(link).toHaveAttribute('data-variant', linkLook);
        await expect(chooseFile).toHaveAttribute('data-variant', fileLook);
        expect(await places()).toEqual(atFirst);
      };
      const linkLeads = () => standsStill('primary', 'text');
      const fileLeads = () => standsStill('text', 'primary');
      await linkLeads();

      await errorReply(page, COMPUTER_LINK, {times: 1});
      await link.click();
      await expect(addDataPage(page).alert).toHaveText("Couldn't send the link. Try again.");
      await linkLeads();

      const release = await holdRequests(page, COMPUTER_LINK);
      try {
        await root.getByRole('button', {name: 'Try again'}).click();
        await expect(root.getByRole('button', {name: 'Sending…'})).toBeVisible();
        await linkLeads();
      } finally {
        release();
      }
      await expect(root.getByRole('status').filter({hasText: 'Link sent to'})).toHaveText(
        `Link sent to ${freshAccount.email}`,
      );
      const sent = root.getByRole('button', {name: 'Link sent', exact: true});
      await expect(sent).toBeFocused();
      await expect(sent).toHaveAttribute('aria-disabled', 'true');
      await fileLeads();
      await skipClock(page, '00:04');
      await expect(root.getByRole('button', {name: /^Resend in \d+s$/})).toBeFocused();
      await fileLeads();
      await skipClock(page, '01:00');
      const resend = root.getByRole('button', {name: 'Resend email'});
      await expect(resend).toBeFocused();
      await fileLeads();
      const again = page.waitForResponse(COMPUTER_LINK);
      await resend.click();
      expect((await again).ok()).toBe(true);
      await expect(sent).toBeFocused();
      await expect(heading('Get your file from Rabobank')).toBeVisible();

      const address = await EmailUtils.getComputerLink(freshAccount.email);
      await onComputer(browser, async (computer) => {
        await computer.goto(address);
        await loginForm(computer).submitWith(freshAccount.email, freshAccount.password);
        await expect(addDataPage(computer).heading('Get your file from Rabobank')).toBeVisible();
      });

      await statementImport(page).fileInput.setInputFiles([
        statementFile('statement.pdf', 'Example text'),
      ]);
      await expect(root.getByRole('button', {name: 'Choose another file'})).toBeVisible();
      await expect(root.getByRole('button', {name: /^Resend in \d+s$/})).toHaveAttribute(
        'data-variant',
        'text',
      );
    });

    test('a bank with the file in its app keeps the link quiet beside the computer steps, and the link asks for the code of two-factor authentication', async ({
      page,
      browser,
      freshAccount,
    }) => {
      const secret = await turnOnThroughApi(page.request, freshAccount.password);
      await setTextSize(page, '150%');
      await page.goto('/add-data?step=file&bank=bunq');
      const {root} = addDataPage(page);
      await expect(root.getByRole('button', {name: 'Choose file'})).toHaveAttribute(
        'data-variant',
        'primary',
      );
      await expect(linkButton(page)).toHaveAttribute('data-variant', 'text');

      const roomForLink = async () => {
        const above = await boxOf(root.getByRole('button', {name: 'On a computer instead'}));
        const below = await boxOf(root.getByRole('button', {name: 'Change bank'}));
        return below.y - above.y;
      };
      const heldRoom = await roomForLink();
      await rateLimited(page, COMPUTER_LINK, {times: 1});
      await linkButton(page).click();
      await root.getByRole('button', {name: 'Try again'}).click();
      await expect(root.getByText(`Link sent to ${freshAccount.email}`)).toBeVisible();
      expect(await roomForLink()).toBeCloseTo(heldRoom, 0);

      const address = await EmailUtils.getComputerLink(freshAccount.email);
      await onComputer(browser, async (computer) => {
        await computer.goto(address);
        const form = loginForm(computer);
        await form.submitWith(freshAccount.email, freshAccount.password);
        await expect(form.codeHeading).toBeVisible();
        await form.code.fill(authenticatorCode(secret, 1));
        await form.submit.click();
        await expect(addDataPage(computer).heading('Get your file from bunq')).toBeVisible();
      });

      await statementImport(page).fileInput.setInputFiles([
        statementFile('statement.pdf', 'Example text'),
      ]);
      await expect(root.getByRole('button', {name: 'Choose another file'})).toBeVisible();
      await expect(root.getByRole('button', {name: /^Resend in \d+s$/})).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await expect(root.getByText(`Link sent to ${freshAccount.email}`)).toBeVisible();
    });

    test('the title of a step breaks into two even lines', async ({
      page,
      freshAccount: _account,
    }) => {
      await page.goto('/add-data?step=file&bank=rabobank');
      const title = addDataPage(page).heading('Get your file from Rabobank');
      await expect(title).toBeVisible();
      expect(await linesOf(title)).toEqual(['Get your file', 'from Rabobank']);
    });

    async function emailLinkTo(page: Page, email: string, bank: string) {
      await stackSetting(page, `${API_URL}/accounts/me`, async (route) => {
        const response = await route.fetch();
        const account = (await response.json()) as Account;
        await fulfillJson<Account>(route, {...account, email}, response);
      });
      await page.goto(`/add-data?step=file&bank=${bank}`);
      await expect(linkButton(page)).toBeVisible();
      const line = addDataPage(page)
        .root.getByRole('status')
        .filter({has: page.locator('[data-words*="Link sent to"]')});
      const heights = async () => {
        const usual = (await boxOf(line)).height;
        let large = 0;
        await atLargeText(page, async () => {
          large = (await boxOf(line)).height;
        });
        return {usual, large};
      };
      const held = await heights();
      await linkButton(page).click();
      await expect(line).toHaveText(`Link sent to ${email}`);
      return {line, held, heights};
    }

    for (const {where, bank} of [
      {where: 'leading the page', bank: 'rabobank'},
      {where: 'beside the computer steps', bank: 'bunq'},
    ])
      for (const width of [320, 390])
        test(`at ${width}px, the line of a sent link ${where} breaks a long email address before its domain, in the room it held`, async ({
          page,
          freshAccount: _account,
        }) => {
          await page.setViewportSize({width, height: 844});
          const {line, held, heights} = await emailLinkTo(page, LONG_EMAIL, bank);
          expect(await heights()).toEqual(held);
          await expectLongEmailFits(page, line);
        });

    test('the line of a sent link stays inside its room for a domain wider than the line', async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width: 320, height: 844});
      const email = `firstname.secondname.middlename.lastname@${'example'.repeat(5)}.example.com`;
      const {line, held, heights} = await emailLinkTo(page, email, 'bunq');
      expect(await heights()).toEqual(held);
      expect((await outside(line, 'span')).filter(Boolean)).toEqual([]);
    });

    test('a refused file is the one failure said, also after a link that could not be sent', async ({
      page,
      freshAccount: _account,
    }) => {
      await page.goto('/add-data?step=file&bank=bunq');
      const {alert} = addDataPage(page);
      await errorReply(page, COMPUTER_LINK, {times: 1});
      await linkButton(page).click();
      await expect(alert).toHaveText("Couldn't send the link. Try again.");
      await statementImport(page).fileInput.setInputFiles([
        statementFile('statement.pdf', 'Example text'),
      ]);
      await expect(alert).toContainText("Can't read this file");
      await expect(linkButton(page)).toBeEnabled();
    });
  });
});
