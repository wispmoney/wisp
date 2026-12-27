import type {Locator, Page, Route} from '@playwright/test';
import type {ErrorResponse, Tag, TagSaveRequest} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  securitySettings,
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
  rateLimited,
} from '../../utils/api-mocks';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {watchSteps} from '../../utils/steps';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {enterAuthenticatorCode} from '../../utils/two-factor';

const PHONE = {width: 390, height: 844};
const DESKTOP = {width: 1280, height: 800};

async function openPasswordForm(page: Page) {
  await page.goto('/settings/security');
  await securitySettings(page).changePassword.click();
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
  await expect(page).toHaveURL(/\/settings\/security\?form=change-password$/);
  await current.fill('example-password');

  await page.reload();
  await expect(form).toBeVisible();
  await expect(current).toHaveValue('');

  await current.fill('example-password');
  await page.goBack();
  await expect(form).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await page.goForward();
  await expect(form).toBeVisible();
  await expect(current).toHaveValue('');

  await current.fill('example-password');
  await backAndForwardAsItCloses(page);
  await expect(form).toBeVisible();
  await expect(current).toHaveValue('');
});

test('a form closed with Escape and opened again with Forward closes with Close, Cancel and Escape, and Back then leaves', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/help');
  await sidebar(page).settings.click();
  await settingsDialog(page).section('Security').click();
  await securitySettings(page).changePassword.click();
  const form = settingsDialog(page).form('Change password');
  await expect(form).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();

  for (const close of [
    () => settingsDialog(page).closeForm.click(),
    () => form.getByRole('button', {name: 'Cancel', exact: true}).click(),
    () => page.keyboard.press('Escape'),
  ]) {
    await page.goForward();
    await expect(form).toBeVisible();
    await close();
    await expect(form).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/security$/);
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/help$/);
});

for (const {what, path, open, title, name, submit, url, method, said} of [
  {
    what: 'name',
    path: '/settings/profile',
    open: /^Name /,
    title: 'Change name',
    name: 'Example Name',
    submit: 'Save',
    url: '/accounts/me',
    method: 'PATCH',
    said: "Couldn't save your name. Try again.",
  },
  {
    what: 'tag',
    path: '/settings/tags',
    open: 'New tag',
    title: 'New tag',
    name: 'Example tag',
    submit: 'Create tag',
    url: '/tags',
    method: 'POST',
    said: "Couldn't create the tag. Try again.",
  },
])
  test(`a ${what} that fails to save while its form moves away is reported once, as a message`, async ({
    page,
  }) => {
    await page.goto(path);
    await settingsDialog(page).root.getByRole('button', {name: open, exact: true}).click();
    const form = settingsDialog(page).form(title);
    await form.getByLabel('Name', {exact: true}).fill(name);
    const release = await holdRequests(page, `${API_URL}${url}`, {
      method,
      then: (route) => fulfillError(route, 500),
    });
    try {
      await form.getByRole('button', {name: submit, exact: true}).click();
      await expect(form.getByRole('button', {name: 'Close', exact: true})).toHaveCount(2);
      await slowSheets(page);
      await page.keyboard.press('Escape');
      await expect(closingSheet(page)).toBeVisible();
    } finally {
      release();
    }
    await expect(toasts(page).filter({hasText: said})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(said))).toBe(1);
  });

const press = (name: string | RegExp) => (page: Page) =>
  page.getByRole('button', {name, exact: true}).click();
const OFFLINE = /^Offline\s· Connect to save$/;
const labelled = (label: string) => (form: Locator) => form.getByLabel(label, {exact: true});
const withPassword = (form: Locator, password: string) =>
  labelled('Current password')(form).fill(password);
const nothingMore = () => Promise.resolve();

async function addTags(page: Page) {
  for (const name of ['Example one', 'Example two'])
    await page.request.post(`${API_URL}/tags`, {
      data: {name, color: 'blue'} satisfies TagSaveRequest,
      headers: APP_ORIGIN_HEADERS,
    });
  await page.reload();
  await page.getByRole('button', {name: /^Example one/}).click();
}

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
      'Too many requests. Wait 30 seconds.',
      (route) => fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429),
    ],
  ]);
}

async function expectNoAnswerInPlace(page: Page, failing: FailingForm) {
  const {send, expectSaid, expectStill} = await expectSaidAfter(page, failing, [
    ["Couldn't confirm it. Check if it worked.", (route) => route.abort()],
  ]);
  await page.context().setOffline(true);
  if (failing.whyOff) {
    await expect(send).toHaveAccessibleName(failing.whyOff);
    await expect(send).toBeDisabled();
    await expectStill('offline');
    return failing.keeps();
  }
  await send.click();
  await expectSaid("Can't reach Wisp. Try again later.");
}

for (const {title, path, open, field, typed, more, whyOff, ...sends} of [
  {
    title: 'New access token',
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
  },
  {
    title: 'New tag',
    path: '/settings/tags',
    open: press('New tag'),
    field: labelled('Name'),
    typed: 'Example',
    more: nothingMore,
    submit: 'Create tag',
    busy: 'Creating…',
    url: `${API_URL}/tags`,
    method: 'POST',
    said: "Couldn't create the tag. Try again.",
  },
  {
    title: 'Edit tag',
    path: '/settings/tags',
    open: addTags,
    field: labelled('Name'),
    typed: 'Example',
    more: nothingMore,
    submit: 'Save',
    busy: 'Saving…',
    url: `${API_URL}/tags/*`,
    method: 'PATCH',
    said: "Couldn't save the tag. Try again.",
  },
  {
    title: 'Change name',
    path: '/settings/profile',
    open: press(/^Name /),
    field: labelled('Name'),
    typed: 'Example',
    more: nothingMore,
    submit: 'Save',
    busy: 'Saving…',
    url: `${API_URL}/accounts/me`,
    method: 'PATCH',
    said: "Couldn't save your name. Try again.",
    whyOff: OFFLINE,
  },
  {
    title: 'Change email',
    path: '/settings/profile',
    open: press(/^Email /),
    field: labelled('New email'),
    typed: 'next@example.com',
    more: withPassword,
    submit: 'Send verification link',
    busy: 'Sending…',
    url: `${API_URL}/auth/change-email/request`,
    method: 'POST',
    said: "Couldn't send a verification link. Try again.",
    whyOff: /^Offline\s· Connect to send$/,
  },
  {
    title: 'Change password',
    path: '/settings/security',
    open: press('Change password'),
    field: labelled('New password'),
    typed: 'another-example-password',
    more: withPassword,
    submit: 'Change password',
    busy: 'Changing password…',
    url: `${API_URL}/auth/change-password`,
    method: 'POST',
    said: "Couldn't change your password. Try again.",
  },
  {
    title: 'Two-factor setup',
    path: '/settings/security',
    open: press('Turn on two-factor authentication'),
    field: labelled('Current password'),
    typed: 'example-password',
    more: nothingMore,
    submit: 'Continue',
    busy: 'Checking…',
    url: `${API_URL}/auth/two-factor/setup`,
    method: 'POST',
    said: "Couldn't start setting up two-factor authentication. Try again.",
  },
])
  for (const width of [390, 1440])
    test(`at ${width}px, "${title}" keeps its place and what was typed while it sends, fails for any reason or is offline, and says why only there`, async ({
      page,
      freshAccount,
    }) => {
      await page.setViewportSize({width, height: 900});
      await page.goto(path);
      await open(page);
      const form = settingsDialog(page).form(title);
      const input = field(form);
      await input.fill(typed);
      await more(form, freshAccount.password);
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

async function expectNoMergeWithoutTags(page: Page, failing: FailingForm) {
  const merges = recordQueries(page, /\/tags\/[^/]+\/merge$/);
  const tagsRead = page.waitForResponse(`${API_URL}/tags`);
  await page.context().setOffline(false);
  await tagsRead;
  await rateLimited(page, `${API_URL}/tags`, {method: 'GET'});
  const {send, expectSaid} = await formInPlace(page, failing);
  await send.click();
  await expectSaid('Too many requests. Wait 30 seconds.');
  expect(merges.all).toHaveLength(0);
}

for (const {width, failure, expectInPlace, thenMerge} of [390, 1440].flatMap((width) => [
  {
    width,
    failure: 'a refusal',
    expectInPlace: expectRefusalsInPlace,
    thenMerge: nothingMore,
  },
  {
    width,
    failure: 'no answer',
    expectInPlace: expectNoAnswerInPlace,
    thenMerge: expectNoMergeWithoutTags,
  },
])) {
  test(`at ${width}px, Merge keeps its place and the chosen tag through ${failure}, and says why only there`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/settings/tags');
    await addTags(page);
    await page.getByRole('button', {name: 'Merge into another tag'}).click();
    const form = settingsDialog(page).form('Merge tag');
    const target = form.getByRole('button', {name: /^Merge into /});
    await target.click();
    await page.getByRole('option', {name: 'Example two'}).click();
    await expect(target).toContainText('Example two');
    const failing = {
      form,
      still: target,
      keeps: () => expect(target).toContainText('Example two'),
      submit: 'Merge tag',
      busy: 'Merging…',
      url: `${API_URL}/tags/*/merge`,
      method: 'POST',
      said: "Couldn't merge the tags. Try again.",
    };
    await expectInPlace(page, failing);
    await thenMerge(page, failing);
  });

  test(`at ${width}px, the authenticator code keeps its place through ${failure}, and says why only there`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/settings/security');
    await press('Turn on two-factor authentication')(page);
    const form = settingsDialog(page).form('Two-factor setup');
    await withPassword(form, freshAccount.password);
    await press('Continue')(page);
    const code = labelled('6-digit code')(form);
    await code.fill('123456');
    await expectInPlace(page, {
      form,
      still: code,
      keeps: () => expect(code).toHaveValue('123456'),
      submit: 'Turn on',
      busy: 'Turning on…',
      url: `${API_URL}/auth/two-factor/enable`,
      method: 'POST',
      said: "Couldn't turn on two-factor authentication. Try again.",
    });
  });
}

for (const {name, open, start, next, back} of [
  {
    name: 'Merge, opened from Edit tag by a double click,',
    open: async (page: Page) => {
      await page.goto('/settings/tags');
      await addTags(page);
    },
    start: (form: Locator) => form.getByRole('button', {name: 'Merge into another tag'}).dblclick(),
    next: (form: Locator) => form.getByRole('button', {name: /^Merge into Choose a tag/}),
    back: (form: Locator) => form.getByRole('button', {name: 'Delete tag'}),
  },
  {
    name: 'the authenticator code',
    open: async (page: Page) => {
      await page.goto('/settings/security');
      await press('Turn on two-factor authentication')(page);
    },
    start: async (form: Locator, password: string) => {
      await withPassword(form, password);
      await press('Continue')(form.page());
    },
    next: (form: Locator) => form.getByRole('group', {name: 'Setup key'}),
    back: labelled('Current password'),
  },
  {
    name: 'the sent email',
    open: async (page: Page) => {
      await page.goto('/settings/profile');
      await press(/^Email /)(page);
    },
    start: async (form: Locator, password: string) => {
      await labelled('New email')(form).fill('next@example.com');
      await withPassword(form, password);
      await press('Send verification link')(form.page());
    },
    next: (form: Locator) => form.getByText('Verification link sent to'),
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
    title: 'Two-factor setup',
    path: '/settings/security?form=two-factor',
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
  await page.goto('/settings/security');
  await page.getByRole('button', {name: 'Turn on two-factor authentication'}).click();
  const form = settingsDialog(page).form('Two-factor setup');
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

test('a tag opened by its address says so when it fails to load, also while trying again, and then opens', async ({
  page,
}) => {
  const created = await page.request.post(`${API_URL}/tags`, {
    data: {name: 'Example tag', color: 'blue'} satisfies TagSaveRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  const {id} = (await created.json()) as Tag;
  await errorReply(page, `${API_URL}/tags`, {method: 'GET'});
  await page.goto(`/settings/tags?form=edit-tag&tag=${id}`);
  const form = settingsDialog(page).form('Edit tag');
  const failed = form.getByRole('heading', {name: "Couldn't load the tag"});
  await expect(failed).toBeVisible({timeout: 9000});
  await page.unroute(`${API_URL}/tags`);
  const release = await holdRequests(page, `${API_URL}/tags`, {method: 'GET'});
  try {
    await form.getByRole('button', {name: 'Try again'}).click();
    await expect(form.getByRole('button', {name: 'Trying again…'})).toBeVisible();
    await expect(failed).toBeVisible();
  } finally {
    release();
  }
  await expect(form.getByLabel('Name', {exact: true})).toHaveValue('Example tag');
});

test('a form keeps what was typed as the window crosses 1000px, and Escape closes the form, back to its button, then Settings', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/help');
  await sidebar(page).settings.click();
  await settingsDialog(page).section('Security').click();
  await securitySettings(page).changePassword.click();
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
  await expect(settingsDialog(page).title('Security')).toBeVisible();
  await expect(securitySettings(page).changePassword).toBeFocused();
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
