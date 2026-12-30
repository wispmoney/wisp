import type {Locator, Page, Route} from '@playwright/test';
import type {ErrorResponse} from '@wisp/contracts';

import {
  API_URL,
  expect,
  loginSettings,
  monthStart,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {
  TOO_MANY_REQUESTS,
  errorReply,
  fulfillError,
  fulfillJson,
  holdRequests,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {recordLayer, settledLayerFrames} from '../../utils/layer-frames';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  isUncovered,
  layoutShifts,
  openPhoneKeyboard,
} from '../../utils/layout';
import {watchSteps} from '../../utils/steps';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {enterAuthenticatorCode} from '../../utils/two-factor';

const PHONE = {width: 390, height: 844};
const DESKTOP = {width: 1280, height: 800};

async function openPasswordForm(page: Page) {
  await page.goto('/settings/login');
  await loginSettings(page).changePassword.click();
  const form = settingsDialog(page).form('Change password');
  await expect(form).toBeVisible();
  return {form, current: form.getByLabel('Current password', {exact: true})};
}

const slowSheets = (page: Page) =>
  page.addStyleTag({content: '[data-layer] { transition-duration: 1.5s !important; }'});
const closingSheet = (page: Page) => page.locator('[data-layer][data-ending-style]');

async function backAndForwardAsItCloses(page: Page) {
  await animationsSettled(page.locator('[data-layer]'));
  const style = await slowSheets(page);
  await page.goBack();
  await expect(closingSheet(page)).toBeVisible();
  await page.goForward();
  await expect(closingSheet(page)).toHaveCount(0);
  await style.evaluate((element) => element.parentNode?.removeChild(element));
}

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({freshAccount: _account}) => {});

test('a form open in the address is empty after a reload, and after Back and Forward, even while it moves away', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const {form, current} = await openPasswordForm(page);
  await expect(page).toHaveURL(/\/settings\/login\?form=change-password$/);
  await current.fill('example-password');

  await page.reload();
  await expect(form).toBeVisible();
  await expect(current).toHaveValue('');

  await current.fill('example-password');
  await page.goBack();
  await expect(form).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/login$/);
  await page.goForward();
  await expect(form).toBeVisible();
  await expect(current).toHaveValue('');

  await current.fill('example-password');
  await backAndForwardAsItCloses(page);
  await expect(form).toBeVisible();
  await expect(current).toHaveValue('');
});

test('a form closed with Escape and opened again with Forward closes with Close and Escape, and Back then leaves', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/help');
  await sidebar(page).settings.click();
  await settingsDialog(page).section('Login and security').click();
  await loginSettings(page).changePassword.click();
  const form = settingsDialog(page).form('Change password');
  await expect(form).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();

  for (const close of [
    () => settingsDialog(page).closeForm.click(),
    () => page.keyboard.press('Escape'),
  ]) {
    await page.goForward();
    await expect(form).toBeVisible();
    await close();
    await expect(form).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/login$/);
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/help$/);
});

test('a month start that fails to save while its form moves away is reported once, as a message', async ({
  page,
}) => {
  await page.goto('/settings/preferences');
  const {row, sheet, day, save} = monthStart(page);
  await row.click();
  await day('10th').click();
  const release = await holdRequests(page, `${API_URL}/accounts/me`, {
    method: 'PATCH',
    then: (route) => fulfillError(route, 500),
  });
  try {
    await save.click();
    await expect(sheet.getByRole('button', {name: 'Close', exact: true})).toHaveCount(1);
    await slowSheets(page);
    await page.keyboard.press('Escape');
    await expect(closingSheet(page)).toBeVisible();
  } finally {
    release();
  }
  const said = "Couldn't save when your months start. Try again.";
  await expect(toasts(page).filter({hasText: said})).toBeVisible();
  expect(await countAfterToasts(page, page.getByText(said))).toBe(1);
});

const press = (name: string | RegExp) => (page: Page) =>
  page.getByRole('button', {name, exact: true}).click();
const OFFLINE = /^Offline\s· Connect to save$/;
const labelled = (label: string) => (form: Locator) => form.getByLabel(label, {exact: true});
const withPassword = (form: Locator, password: string) =>
  labelled('Current password')(form).fill(password);
const LINE_ABOVE_BUTTON = 39;
const nothingMore = () => Promise.resolve();

type FailingForm = {
  form: Locator;
  still: Locator;
  keeps: () => Promise<void>;
  submit: string;
  busy: string;
  url: string;
  method: string;
  said: string;
  whyOff?: RegExp;
};

async function formInPlace(page: Page, {form, still, keeps}: FailingForm) {
  await animationsSettled(form);
  const send = form.locator('button[type=submit]');
  const places = async () => ({
    window: await boxOf(form),
    title: await boxOf(form.getByRole('heading').first()),
    still: await boxOf(still),
    submit: (await boxOf(send)).y,
  });
  const before = await places();
  const expectSaid = async (text: string) => {
    await expect(form.getByRole('alert').filter({hasText: /./})).toHaveText(text);
    expect(layoutShifts(before, await places()), text).toEqual([]);
    await keeps();
    await expect(send).toBeEnabled();
    expect(await countAfterToasts(page, toasts(page)), text).toBe(0);
  };
  const expectStill = async (when: string) =>
    expect(layoutShifts(before, await places()), when).toEqual([]);
  return {send, expectSaid, expectStill};
}

async function expectSaidAfter(
  page: Page,
  failing: FailingForm,
  failures: [string, (route: Route) => Promise<void>][],
) {
  const {form, busy, url, method} = failing;
  const {send, expectSaid, expectStill} = await formInPlace(page, failing);
  for (const [text, then] of failures) {
    const release = await holdRequests(page, url, {method, then});
    try {
      await send.click();
      await expect(form.getByRole('button', {name: busy})).toBeVisible();
      await expectStill(`sending, before: ${text}`);
    } finally {
      release();
    }
    await expectSaid(text);
    await page.unroute(url);
  }
  return {send, expectSaid, expectStill};
}

async function expectRefusalsInPlace(page: Page, failing: FailingForm) {
  await expectSaidAfter(page, failing, [
    [failing.said, (route) => fulfillError(route, 500)],
    [
      'Too many requests. Try again in 30 seconds.',
      (route) => fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429),
    ],
  ]);
}

async function expectNoAnswerInPlace(page: Page, failing: FailingForm) {
  const {send, expectSaid, expectStill} = await expectSaidAfter(page, failing, [
    ["Couldn't confirm it. Check it before you try again.", (route) => route.abort()],
  ]);
  await page.context().setOffline(true);
  if (failing.whyOff) {
    await expect(send).toHaveAccessibleName(failing.whyOff);
    await expect(send).toBeDisabled();
    await expectStill('offline');
    return failing.keeps();
  }
  await send.click();
  await expectSaid("Can't reach Wisp. Try again in a moment.");
}

for (const {title, intro, path, open, field, typed, more, whyOff, ...sends} of [
  {
    title: 'New access token',
    intro: 'Create a read-only token for an AI tool.',
    path: '/settings/integrations',
    open: press('New token'),
    field: labelled('Name'),
    typed: 'Example',
    more: withPassword,
    submit: 'Create token',
    busy: 'Creating…',
    url: `${API_URL}/personal-access-tokens`,
    method: 'POST',
    said: "Couldn't create your token. Try again.",
    whyOff: /^Offline\s· Connect to create$/,
  },
  {
    title: 'Change email',
    intro: /^You get a link at your new address\. \S+ keeps working until you open it\.$/,
    path: '/settings/login',
    open: press(/^Email /),
    field: labelled('New email'),
    typed: 'next@example.com',
    more: withPassword,
    submit: 'Send confirmation link',
    busy: 'Sending…',
    url: `${API_URL}/auth/change-email/request`,
    method: 'POST',
    said: "Couldn't send the link. Try again.",
    whyOff: /^Offline\s· Connect to send$/,
  },
  {
    title: 'Change password',
    intro: 'This logs out your other devices, and your access tokens stop working.',
    path: '/settings/login',
    open: press(/^Password/),
    field: labelled('New password'),
    typed: 'another-example-password',
    more: withPassword,
    submit: 'Change password',
    busy: 'Changing password…',
    url: `${API_URL}/auth/change-password`,
    method: 'POST',
    said: "Couldn't change your password. Try again.",
    whyOff: OFFLINE,
  },
  {
    title: 'Two-factor authentication',
    intro: 'Enter your password to set up two-factor authentication.',
    path: '/settings/login',
    open: press(/^Two-factor/),
    field: labelled('Current password'),
    typed: 'example-password',
    more: nothingMore,
    submit: 'Continue',
    busy: 'Checking…',
    url: `${API_URL}/auth/two-factor/setup`,
    method: 'POST',
    said: "Couldn't start the setup. Try again.",
    whyOff: OFFLINE,
  },
]) {
  for (const width of [390, 1440])
    test(`at ${width}px, "${title}" says what it does under its title, and keeps its place and what was typed while it sends, fails for any reason or is offline, and says why only there`, async ({
      page,
      freshAccount,
    }) => {
      await page.setViewportSize({width, height: 900});
      await page.goto(path);
      await open(page);
      const form = settingsDialog(page).form(title);
      const input = field(form);
      await expect(form).toHaveAccessibleDescription(intro);
      await animationsSettled(form);
      const [heading, explained, label, first] = await Promise.all(
        [
          form.getByRole('heading', {name: title}),
          form.getByRole('paragraph').filter({hasText: intro}),
          form.locator('label').first(),
          form.locator('input').first(),
        ].map(boxOf),
      );
      expect(explained.y - heading.y - heading.height).toBeCloseTo(8, 0);
      expect(label.y - explained.y - explained.height).toBeGreaterThanOrEqual(20);
      expect(explained.y + explained.height).toBeLessThanOrEqual(first.y);
      const foot = await boxOf(form.locator('footer'));
      const button = await boxOf(form.getByRole('button', {name: sends.submit}));
      expect(button.y - foot.y).toBeCloseTo(LINE_ABOVE_BUTTON, 0);
      await input.fill(typed);
      await more(form, freshAccount.password);
      await page.setViewportSize({width, height: 480});
      await atLargeText(page, () =>
        expect(form.getByRole('button', {name: sends.submit})).toBeInViewport({ratio: 1}),
      );
      await page.setViewportSize({width, height: 900});
      await animationsSettled(form);
      const failing = {
        form,
        still: input,
        keeps: () => expect(input).toHaveValue(typed),
        whyOff,
        ...sends,
      };
      await expectRefusalsInPlace(page, failing);
      await expectNoAnswerInPlace(page, failing);
    });

  test(`above a phone's keyboard with 150% text, each field of "${title}" stays in view under a failure, also while the keyboard closes, and its button can be reached`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width: 320, height: 850});
    await page.goto(path);
    await open(page);
    const form = settingsDialog(page).form(title);
    await field(form).fill(typed);
    await more(form, freshAccount.password);
    await errorReply(page, sends.url, {status: 500});
    await atLargeText(page, async () => {
      await form.getByRole('button', {name: sends.submit}).click();
      const failure = form.getByRole('alert').filter({hasText: /./});
      await expect(failure).toHaveText(sends.said);
      const inView = async (part: Locator, above = 200) => {
        const {y, height} = await boxOf(part);
        return y >= 0 && y + height <= above && (await isUncovered(part));
      };
      for (const input of await form.locator('input:visible').all()) {
        await input.focus();
        for (const above of [390, 430]) {
          await openPhoneKeyboard(page, 200);
          await expect.poll(() => inView(input)).toBe(true);
          await openPhoneKeyboard(page, above);
          await nextFrames(page);
          expect(await inView(input, above), `${above} px`).toBe(true);
        }
      }
      await openPhoneKeyboard(page, 200);
      const again = form.getByRole('button', {name: 'Try again'});
      await again.hover();
      await expect.poll(() => inView(again)).toBe(true);
    });
  });
}

for (const {width, failure, expectInPlace} of [390, 1440].flatMap((width) => [
  {
    width,
    failure: 'a refusal',
    expectInPlace: expectRefusalsInPlace,
  },
  {
    width,
    failure: 'no answer',
    expectInPlace: expectNoAnswerInPlace,
  },
])) {
  test(`at ${width}px, the authenticator code keeps its place through ${failure}, and says why only there`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/settings/login');
    await press(/^Two-factor/)(page);
    const form = settingsDialog(page).form('Two-factor authentication');
    await withPassword(form, freshAccount.password);
    await press('Continue')(page);
    const code = labelled('6-digit code')(form);
    await expect(code).toBeVisible();
    await animationsSettled(form);
    const [field, turnOn] = await Promise.all(
      [code, form.getByRole('button', {name: 'Turn on', exact: true})].map(boxOf),
    );
    expect(turnOn.y - field.y - field.height).toBeLessThan(76);
    await code.fill('123456');
    await expectInPlace(page, {
      form,
      still: code,
      keeps: () => expect(code).toHaveValue('123456'),
      submit: 'Turn on',
      busy: 'Turning on…',
      url: `${API_URL}/auth/two-factor/enable`,
      method: 'POST',
      said: "Couldn't turn it on. Try again.",
      whyOff: OFFLINE,
    });
  });
}

for (const {name, open, start, next, back} of [
  {
    name: 'the sent email',
    open: async (page: Page) => {
      await page.goto('/settings/login');
      await press(/^Email /)(page);
    },
    start: async (form: Locator, password: string) => {
      await labelled('New email')(form).fill('next@example.com');
      await withPassword(form, password);
      await press('Send confirmation link')(form.page());
    },
    next: (form: Locator) => form.getByText('Confirmation link sent to'),
    back: labelled('New email'),
  },
])
  test(`${name} slides in as the next step, and its form slides back`, async ({
    page,
    freshAccount,
  }) => {
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await open(page);
    const form = page.locator('[data-layer]').first();
    await expect(back(form)).toBeVisible();
    await animationsSettled(form);
    const seen = await watchSteps(form);
    await start(form, freshAccount.password);
    await expect(next(form)).toBeVisible();
    await expect(page.locator('[data-layer]')).toHaveCount(1);
    await animationsSettled(form);
    await page.keyboard.press('Escape');
    await expect(back(form)).toBeVisible();
    expect((await seen()).from).toEqual(['right', 'left']);
  });

test('on a phone, a form opened while another one still closes moves up once, at its own height', async ({
  page,
}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.setViewportSize(PHONE);
  const {form: closing} = await openPasswordForm(page);
  await animationsSettled(closing);
  const {height: closingHeight} = await boxOf(closing);
  await slowSheets(page);
  await recordLayer(page);
  await closing.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(closingSheet(page)).toBeVisible();
  await loginSettings(page).twoFactor.click();
  const frames = (await settledLayerFrames(page, {inNextStep: true})).filter(({step}) => step > 0);
  const {height} = await boxOf(settingsDialog(page).form('Two-factor authentication'));
  expect(height).not.toBeCloseTo(closingHeight, 0);
  expect(frames[0].bottom).toBeGreaterThan(PHONE.height);
  expect(frames.filter(({top, bottom}) => Math.abs(bottom - top - height) > 0.5)).toEqual([]);
  const movesBack = frames.filter(
    ({bottom}, index) => bottom > frames[Math.max(0, index - 1)].bottom + 0.5,
  );
  expect(movesBack).toEqual([]);
});

for (const {shown, title, path, start, submit, secret} of [
  {
    shown: 'a new access token',
    title: 'New access token',
    path: '/settings/integrations?form=new-token',
    start: async (form: Locator, password: string) => {
      await labelled('Name')(form).fill('Example');
      await withPassword(form, password);
    },
    submit: 'Create token',
    secret: labelled('Access token'),
  },
  {
    shown: 'the backup codes',
    title: 'Two-factor authentication',
    path: '/settings/login?form=two-factor',
    start: async (form: Locator, password: string) => {
      await withPassword(form, password);
      await press('Continue')(form.page());
      await enterAuthenticatorCode(form);
    },
    submit: 'Turn on',
    secret: (form: Locator) => form.getByRole('list', {name: 'Backup codes'}),
  },
])
  for (const width of [390, 1440])
    test(`at ${width}px, the second press of a double click and a press outside keep ${shown}, and Escape closes the form`, async ({
      page,
      freshAccount,
    }) => {
      await page.setViewportSize({width, height: 900});
      await page.goto(path);
      const form = settingsDialog(page).form(title);
      await start(form, freshAccount.password);
      await animationsSettled(form);
      const send = await boxOf(form.getByRole('button', {name: submit, exact: true}));
      const [x, y] = [send.x + send.width / 2, send.y + send.height - 4];
      await page.mouse.click(x, y);
      await expect(secret(form)).toBeVisible();
      await page.mouse.down({clickCount: 2});
      await page.mouse.up({clickCount: 2});
      await animationsSettled(form);
      await page.mouse.click(5, 5);
      await expect(form).not.toHaveAttribute('data-ending-style');
      await expect(secret(form)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(form).toHaveCount(0);
    });

test('backup codes are gone after Back and Forward while the form moves away', async ({
  page,
  freshAccount,
}) => {
  await page.goto('/settings/login');
  await loginSettings(page).twoFactor.click();
  const form = settingsDialog(page).form('Two-factor authentication');
  const password = form.getByLabel('Current password', {exact: true});
  await password.fill(freshAccount.password);
  await form.getByRole('button', {name: 'Continue', exact: true}).click();
  await enterAuthenticatorCode(form);
  await form.getByRole('button', {name: 'Turn on', exact: true}).click();
  const codes = form.getByRole('list', {name: 'Backup codes'});
  await expect(codes).toBeVisible();

  await backAndForwardAsItCloses(page);
  await expect(password).toHaveValue('');
  await expect(codes).toHaveCount(0);
});

test('a form keeps what was typed as the window crosses 1000px, and Escape closes the form, back to its button, then Settings', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/help');
  await sidebar(page).settings.click();
  await settingsDialog(page).section('Login and security').click();
  await loginSettings(page).changePassword.click();
  const form = settingsDialog(page).form('Change password');
  const current = form.getByLabel('Current password', {exact: true});
  await current.fill('example-password');
  await page.setViewportSize(PHONE);
  await expect(current).toHaveValue('example-password');
  await page.setViewportSize(DESKTOP);
  await expect(page.locator('html')).not.toHaveAttribute('data-dockless');
  await expect(current).toHaveValue('example-password');

  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(settingsDialog(page).title('Login and security')).toBeVisible();
  await expect(loginSettings(page).changePassword).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/help$/);
});

for (const [name, viewport] of Object.entries({'a phone': PHONE, 'a computer': DESKTOP}))
  test(`on ${name}, nothing leaves the form while a token is created, and the token is gone after Back and Forward`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/help');
    await page.goto('/settings/integrations');
    await page.getByRole('button', {name: 'New token', exact: true}).click();
    const form = settingsDialog(page).form('New access token');
    await form.getByLabel('Name', {exact: true}).fill('Example integration');
    await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    const release = await holdRequests(page, `${API_URL}/personal-access-tokens`, {method: 'POST'});
    const token = form.getByLabel('Access token', {exact: true});
    try {
      await form.getByRole('button', {name: 'Create token', exact: true}).click();
      await expect(form.getByRole('button', {name: 'Creating…'})).toBeDisabled();
      await expect(settingsDialog(page).closeForm).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Escape');
      await page.mouse.click(5, 5);
      await page.goBack();
      await expect(page).toHaveURL(/\/settings\/integrations\?form=new-token$/);
      await expect(form).toBeVisible();
    } finally {
      release();
    }
    await expect(token).toHaveValue(/^wisp_pat_/);

    await backAndForwardAsItCloses(page);
    await expect(form).toBeVisible();
    await expect(token).toHaveCount(0);
    await expect(form.getByLabel('Name', {exact: true})).toHaveValue('');
    await page.goBack();
    await expect(form).toBeHidden();
    await expect(page.getByText('Example integration')).toBeVisible();
  });
