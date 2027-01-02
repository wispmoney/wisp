import type {APIRequestContext, Browser, Page} from '@playwright/test';

import {OTHER_PASSWORD, PASSWORD, UNKNOWN_TOKEN} from '../../data/auth.data';
import {
  createUnverifiedAccount,
  createVerifiedAccount,
  expect,
  loginForm,
  signupForm,
  test,
} from '../../fixtures';
import {resetLinkFor} from '../../utils/access-pages';
import {holdRequests, loseConnection, rateLimited, worstCaseReply} from '../../utils/api-mocks';
import {LONG_EMAIL, expectLongEmailFits} from '../../utils/broken-words';
import {EmailUtils} from '../../utils/email-utils';
import {
  allOf,
  animationsSettled,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  gapBetween,
  layoutShifts,
  setTextSize,
} from '../../utils/layout';
import {turnOnThroughApi} from '../../utils/two-factor';
import {withSearchParams} from '../../utils/url';

const WIDTHS = [320, 390, 1000, 1440];
const HEIGHT = 800;
const EMAIL = 'user@example.com';
const RESET_LINK = withSearchParams('/reset-password', {token: UNKNOWN_TOKEN, email: EMAIL});

const title = (page: Page, name: string) => page.getByRole('heading', {level: 1, name});

async function setNewPassword(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole('textbox', {name: 'New password'}).fill(OTHER_PASSWORD);
  await page.getByRole('button', {name: 'Reset password'}).click();
}

async function requestReset(page: Page, address: string) {
  await page.goto('/reset-password');
  await loginForm(page).email.fill(address);
  await page.getByRole('button', {name: 'Send reset link'}).click();
}

async function openCodeStep(page: Page, request: APIRequestContext) {
  const account = await createVerifiedAccount(request);
  await turnOnThroughApi(request, account.password);
  await loginForm(page).logIn(account.email, account.password);
}

type Open = (page: Page, request: APIRequestContext) => Promise<unknown>;

const PAGES: [name: string, open: Open, controlsBesideAt?: number[]][] = [
  ['Log in to Wisp', (page) => page.goto('/login')],
  ['Create your account', (page) => page.goto('/signup')],
  ['Enter your code', openCodeStep],
  [
    'Check your email',
    (page) => page.goto(withSearchParams('/verify-email', {email: EMAIL, code: '123456'})),
  ],
  ['Reset your password', (page) => page.goto('/reset-password')],
  ['Check your email', (page) => requestReset(page, EmailUtils.uniqueAddress())],
  ['Choose a new password', (page) => page.goto(RESET_LINK)],
  [
    'Your password was changed',
    async (page, request) => {
      const {email} = await createVerifiedAccount(request);
      await requestReset(page, email);
      await expect(title(page, 'Check your email')).toBeVisible();
      await setNewPassword(page, await resetLinkFor(email));
    },
  ],
  ["This link doesn't work or has expired", (page) => setNewPassword(page, RESET_LINK)],
  ['Turn off this reminder?', (page) => page.goto(`/reminder-off#${UNKNOWN_TOKEN}`)],
  [
    'The reminder is off',
    async (page) => {
      await worstCaseReply(page, '**/import-reminders/unsubscribe', (route) =>
        route.fulfill({status: 204}),
      );
      await page.getByRole('button', {name: 'Turn off reminder'}).click();
    },
    [],
  ],
  ["This link doesn't work", (page) => page.goto('/reminder-off')],
  ['Try the demo', (page) => page.goto('/demo')],
  ['Your demo has ended', (page) => page.goto('/demo?ended=true')],
];
const PAGES_WITH_ADDRESS: [where: string, name: string, open: (page: Page) => Promise<unknown>][] =
  [
    [
      'where a code is asked for',
      'Check your email',
      (page) => page.goto(withSearchParams('/verify-email', {email: LONG_EMAIL, code: '123456'})),
    ],
    ['after asking for a reset link', 'Check your email', (page) => requestReset(page, LONG_EMAIL)],
    [
      'above a new password',
      'Choose a new password',
      (page) =>
        page.goto(withSearchParams('/reset-password', {token: UNKNOWN_TOKEN, email: LONG_EMAIL})),
    ],
  ];
const FIRST_CONTROL = '.step-body :is([data-field], button, a)';

const wordsAlone = (page: Page) =>
  page.locator('h1').evaluate((heading) => {
    const texts = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const lines = new Map<number, string[]>();
    for (let text = texts.nextNode(); text; text = texts.nextNode())
      for (const {0: word, index} of text.nodeValue!.matchAll(/\S+/g)) {
        const place = document.createRange();
        place.setStart(text, index);
        place.setEnd(text, index + word.length);
        const line = Math.round(place.getBoundingClientRect().bottom / 10);
        lines.set(line, [...(lines.get(line) ?? []), word]);
      }
    return [...lines.values()].filter((words) => words.length === 1).flat();
  });

const top = async (page: Page, part: string) => (await boxOf(page.locator(part).first())).y;

async function settled(page: Page, name: string) {
  await expect(title(page, name)).toBeVisible();
  await expectLoaded(page);
  await page.evaluate(() => document.fonts.ready);
  await animationsSettled(page.locator('main'));
}

async function formPlaces(page: Page) {
  const form = page.locator('form');
  await expect(form).toBeVisible();
  await expectLoaded(page);
  await animationsSettled(page.locator('main'));
  const parts = [
    page.locator('h1'),
    ...(await allOf(form.locator('[data-field]'))),
    form.locator('button[type=submit]'),
    page.locator('.page-lines').last(),
  ];
  return Promise.all(
    parts.map(async (part) => {
      const {y, height} = await boxOf(part);
      return {top: y, bottom: y + height};
    }),
  );
}

test.describe('Pages for people who are not logged in', () => {
  // Playwright: page.route never sees what a service worker serves.
  test.use({serviceWorkers: 'block'});

  for (const [where, name, open] of PAGES_WITH_ADDRESS)
    test(`at 320px a long email address ${where} stays inside the page and breaks before its domain`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 320, height: HEIGHT});
      await open(page);
      await settled(page, name);
      await expectLongEmailFits(page, page.locator('main'));
    });

  test('every title and first control starts at one height, with no word alone and Help in the top row', async ({
    page,
    request,
  }) => {
    test.slow();
    const starts = new Map<string, number>();
    const expectStart = async (part: string, selector: string, name: string) => {
      const y = await top(page, selector);
      starts.set(part, starts.get(part) ?? y);
      expect(layoutShifts(starts.get(part), y), `${part}: ${name}`).toEqual([]);
    };
    for (const [name, open, besides = [1000, 1440]] of PAGES) {
      await open(page, request);
      await settled(page, name);
      await expect(page.locator('header').getByRole('link', {name: 'Help'})).toBeVisible();
      for (const width of WIDTHS) {
        await page.setViewportSize({width, height: HEIGHT});
        await expectNoHorizontalOverflow(page);
        await expect.poll(() => wordsAlone(page), `${name} at ${width}px`).toEqual([]);
        await expectStart(`title at ${width}px`, 'h1', name);
      }
      for (const width of besides) {
        await page.setViewportSize({width, height: HEIGHT});
        await expectStart(`first control at ${width}px`, FIRST_CONTROL, name);
      }
    }
  });

  test('switching between login and sign-up moves no title, field, button or link', async ({
    page,
  }) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({width, height: HEIGHT});
      await page.goto('/login');
      await settled(page, 'Log in to Wisp');
      const login = await formPlaces(page);
      const ribbon = await boxOf(page.locator('.ribbon-edge svg'));
      await loginForm(page).signUp.click();
      await settled(page, 'Create your account');
      expect(layoutShifts(login, await formPlaces(page)), `${width}px`).toEqual([]);
      expect(layoutShifts(ribbon, await boxOf(page.locator('.ribbon-edge svg')))).toEqual([]);
    }
  });

  test('on a phone of any height the ribbon spans the width above the title', async ({page}) => {
    await page.goto('/login');
    await settled(page, 'Log in to Wisp');
    for (const [width, height] of [
      [320, 568],
      [390, 660],
      [390, HEIGHT],
      [430, 932],
    ]) {
      await page.setViewportSize({width, height});
      const ribbon = await boxOf(page.locator('.ribbon-edge svg'));
      expect(layoutShifts({x: 0, width}, {x: ribbon.x, width: ribbon.width})).toEqual([]);
      expect(ribbon.y + ribbon.height).toBeLessThanOrEqual(await top(page, 'h1'));
      expect(ribbon.y).toBeGreaterThanOrEqual((await boxOf(page.locator('header'))).height);
    }
  });

  test('the ribbon gives way in a low window and above the keyboard, on login and sign-up alike', async ({
    page,
  }) => {
    for (const makeLow of [
      () => page.setViewportSize({width: 390, height: 500}),
      async () => {
        await page.setViewportSize({width: 390, height: HEIGHT});
        await page.addInitScript(() =>
          Object.defineProperty(VisualViewport.prototype, 'height', {get: () => 420}),
        );
      },
    ]) {
      await makeLow();
      const places = [];
      for (const address of ['/login', '/signup']) {
        await page.goto(address);
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.locator('.ribbon-edge')).toBeHidden();
        places.push(await formPlaces(page));
      }
      expect(layoutShifts(places[0], places[1])).toEqual([]);
      expect(places[0][0].top).toBeLessThan(100);
    }
  });

  test('the code step keeps its field in view in a low window with large text', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({width: 390, height: 300});
    await setTextSize(page, '150%');
    await openCodeStep(page, request);
    await settled(page, 'Enter your code');
    await expect(loginForm(page).code).toBeFocused();
    await expect(loginForm(page).code).toBeInViewport({ratio: 1});
  });

  for (const width of [390, 1440])
    test(`forms and links keep the same gaps on every page at ${width}px`, async ({page}) => {
      await page.setViewportSize({width, height: HEIGHT});
      const gaps = [];
      for (const [name, open] of [
        ['Log in to Wisp', (one) => one.goto('/login')],
        ['Create your account', (one) => one.goto('/signup')],
        ['Reset your password', (one) => one.goto('/reset-password')],
        ['Choose a new password', (one) => one.goto(RESET_LINK)],
        ["This link doesn't work or has expired", (one) => setNewPassword(one, RESET_LINK)],
      ] satisfies [string, (one: Page) => Promise<unknown>][]) {
        await open(page);
        await settled(page, name);
        const button = page.locator('.step-body [data-variant=primary]');
        const field = page.locator('[data-field]').last();
        gaps.push({
          name,
          toLinks: await gapBetween(button, page.locator('.page-lines').last()),
          ...((await field.count()) > 0 && {
            toButton: await gapBetween(field, button),
          }),
        });
      }
      const expected = [
        {name: 'Log in to Wisp', toButton: 32, toLinks: 68},
        {name: 'Create your account', toButton: 32, toLinks: 68},
        {name: 'Reset your password', toButton: 32, toLinks: 32},
        {name: 'Choose a new password', toButton: 32, toLinks: 32},
        {name: "This link doesn't work or has expired", toLinks: 32},
      ];
      expect(layoutShifts(expected, gaps)).toEqual([]);
    });

  for (const width of [320, 390, 1440])
    test(`a failure of one line uses the room that is there at ${width}px`, async ({
      page,
      request,
    }) => {
      await page.setViewportSize({width, height: HEIGHT});
      const {email} = await createUnverifiedAccount(request);
      await page.goto('/login');
      const login = loginForm(page);
      const loginAtRest = await formPlaces(page);
      await login.submitWith(email, `${PASSWORD}-wrong`);
      const refused = page.getByRole('alert').filter({hasText: 'The email or password is wrong.'});
      await expect(refused).toBeVisible();
      await expectLoaded(page);
      const [line, button] = [await boxOf(refused), await boxOf(login.submit)];
      expect(line.y + line.height).toBeLessThanOrEqual(button.y);
      expect(layoutShifts(loginAtRest, await formPlaces(page))).toEqual([]);

      await page.goto('/signup');
      const signUp = signupForm(page);
      const signUpAtRest = await formPlaces(page);
      await signUp.signUp({email: EMAIL, password: '123'});
      await expect(page.getByText('Use at least 8 characters.')).toBeVisible();
      expect(layoutShifts(signUpAtRest, await formPlaces(page))).toEqual([]);
      await signUp.signUp({email: 'someone@yopmail.com'});
      await expect(page.getByText("That's a disposable address.")).toBeVisible();
      expect(layoutShifts(signUpAtRest, await formPlaces(page))).toEqual([]);

      await page.goto(`/reminder-off#${UNKNOWN_TOKEN}`);
      await settled(page, 'Turn off this reminder?');
      const turnOff = page.locator('.step-body').getByRole('button');
      const askedAt = await boxOf(turnOff);
      await loseConnection(page, '**/import-reminders/unsubscribe');
      await turnOff.click();
      await expect(page.getByRole('alert').filter({hasText: /\S/})).toBeVisible();
      await expectLoaded(page);
      expect(layoutShifts(askedAt, await boxOf(turnOff))).toEqual([]);
    });

  test('at 320px a problem that does not fit beside "Forgot your password?" goes under the field and moves the page once, never by typing', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({width: 320, height: HEIGHT});
    await page.goto('/login');
    const {email, password, submit} = loginForm(page);
    const [, , , atRest] = await formPlaces(page);
    await loginForm(page).submitWith(EMAIL, '123');
    const problem = page.getByRole('alert').filter({hasText: 'Use at least 8 characters.'});
    await expect(problem).toBeVisible();
    await expect(password).toHaveAccessibleDescription('Use at least 8 characters.');
    await expectLoaded(page);
    expect((await boxOf(problem)).y).toBeGreaterThan((await boxOf(password)).y);
    expect((await boxOf(submit)).y).toBeGreaterThan(atRest.top);
    const answered = await formPlaces(page);
    await password.fill(PASSWORD);
    await expect(problem).toBeHidden();
    expect(layoutShifts(answered, await formPlaces(page))).toEqual([]);

    await email.fill((await createUnverifiedAccount(request)).email);
    await password.fill(`${PASSWORD}-wrong`);
    await submit.click();
    await expect(
      page.getByRole('alert').filter({hasText: 'The email or password is wrong.'}),
    ).toBeVisible();
    const refused = await formPlaces(page);
    await password.fill('1');
    await expect(page.getByRole('alert').filter({hasText: /\S/})).toHaveCount(0);
    expect(layoutShifts(refused, await formPlaces(page))).toEqual([]);
  });

  test('at 320px with large text a problem of two lines gives way without moving the field being typed in', async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: HEIGHT});
    await setTextSize(page, '150%');
    await page.goto('/signup');
    const form = signupForm(page);
    const {email} = form;
    const atRest = await formPlaces(page);
    await form.signUp({email: 'someone@yopmail.com', password: PASSWORD});
    const disposable = page.getByText("That's a disposable address.");
    await expect(disposable).toBeVisible();
    const refused = await formPlaces(page);
    expect(refused[1].top).toBeGreaterThan(atRest[1].top);
    await email.fill(EMAIL);
    await expect(disposable).toBeHidden();
    expect(layoutShifts(refused, await formPlaces(page))).toEqual([]);
  });

  for (const {width, text, lines, takesRoom} of [
    {width: 390, text: '100%', lines: 'one line', takesRoom: false},
    {width: 1440, text: '100%', lines: 'one line', takesRoom: false},
    {width: 320, text: '150%', lines: 'two lines', takesRoom: true},
  ])
    test(`a refused code of ${lines} keeps its room at a backup code, a new press and a second refusal, at ${width}px and ${text} text`, async ({
      page,
      request,
    }) => {
      await page.setViewportSize({width, height: HEIGHT});
      await setTextSize(page, text);
      await openCodeStep(page, request);
      await settled(page, 'Enter your code');
      const {code} = loginForm(page);
      const button = page.locator('form button[type=submit]');
      const places = async () => [await boxOf(page.getByRole('textbox')), await boxOf(button)];
      const refused = page.getByRole('alert').filter({hasText: "That code didn't work."});
      const atRest = await places();
      await code.fill('000000');
      await button.click();
      await expect(refused).toBeVisible();
      await expectLoaded(page);
      const refusedAt = await places();
      const moved = refusedAt.map(({y}, at) => y - atRest[at].y);
      expect(moved.map((by) => by > 0.05)).toEqual([takesRoom, takesRoom]);
      expect(moved.filter((by) => by < -0.05)).toEqual([]);

      for (const kind of ['Use a backup code', 'Use your authenticator app']) {
        await page.getByRole('button', {name: kind}).click();
        await expect(refused).toBeHidden();
        expect(layoutShifts(refusedAt, await places()), kind).toEqual([]);
      }

      const pressAgain = async () => {
        const release = await holdRequests(page, '**/auth/login', {times: 1});
        try {
          await button.click();
          await expect(button).toHaveAttribute('aria-busy', 'true');
          await expect(refused).toBeHidden();
          expect(layoutShifts(refusedAt, await places())).toEqual([]);
        } finally {
          release();
        }
        await expect(refused).toBeVisible();
        await expectLoaded(page);
        expect(layoutShifts(refusedAt, await places())).toEqual([]);
      };
      await code.fill('111111');
      await pressAgain();
      await pressAgain();
    });

  test('at 320px with large text a refused resend keeps its room at the next press and when the email is sent', async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: 1000});
    await setTextSize(page, '150%');
    await requestReset(page, EmailUtils.uniqueAddress());
    await settled(page, 'Check your email');
    const resend = page.locator('.page-lines').getByRole('button').first();
    const atRest = await boxOf(resend);
    await rateLimited(page, '**/auth/reset-password/request', {times: 1});
    await resend.click();
    const refused = page.getByRole('alert').filter({hasText: /\S/});
    await expect(refused).toBeVisible();
    await expectLoaded(page);
    const refusedAt = await boxOf(resend);
    expect(refusedAt.y).toBeGreaterThan(atRest.y);
    await resend.click();
    await expect(refused).toBeHidden();
    await expect(resend).toHaveText(/Link sent/);
    expect(layoutShifts(refusedAt, await boxOf(resend))).toEqual([]);
  });

  test('a title shrinks by 15% at most to fit one line, also with large text', async ({page}) => {
    await page.setViewportSize({width: 320, height: HEIGHT});
    const words = title(page, 'Reset your password').getByText('Reset your password');
    const size = () => words.evaluate((one) => parseFloat(getComputedStyle(one).fontSize));
    await page.goto('/reset-password');
    await settled(page, 'Reset your password');
    const usual = await size();
    await setTextSize(page, '150%');
    await page.reload();
    await settled(page, 'Reset your password');
    expect(await size()).toBeGreaterThanOrEqual(0.85 * 1.5 * usual);
  });

  test('fields keep one gap at 320px, also where a hint does not fit beside its label', async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: HEIGHT});
    const gaps = [];
    for (const address of ['/login', withSearchParams('/verify-email', {email: EMAIL})]) {
      await page.goto(address);
      const [, first, second] = await formPlaces(page);
      gaps.push(second.top - first.bottom);
    }
    expect(layoutShifts(gaps[0], gaps[1])).toEqual([]);
    const hint = page.getByText('The password you chose when you signed up.');
    expect((await boxOf(hint)).y).toBeGreaterThan((await boxOf(loginForm(page).password)).y);
  });

  test('Help keeps the typed email on sign-up and password reset', async ({page}) => {
    for (const [address, name] of [
      ['/signup', 'Create your account'],
      ['/reset-password', 'Reset your password'],
    ]) {
      await page.goto(address);
      await signupForm(page).email.fill(EMAIL);
      await loginForm(page).help.click();
      await expect(page).toHaveURL('/help');
      await expect(title(page, 'Help')).toBeVisible();
      await page.goBack();
      await expect(title(page, name)).toBeVisible();
      await expect(signupForm(page).email).toHaveValue(EMAIL);
    }
  });
});

const MARK_ROOM = 64;

async function titlesAt(browser: Browser, page: Page, width: number) {
  const signedOut = await browser.newContext({storageState: {cookies: [], origins: []}});
  const titleAt = async (one: Page, url: string) => {
    await one.setViewportSize({width, height: HEIGHT});
    await one.goto(url);
    await expect(one.locator('h1')).toBeVisible();
    await expectLoaded(one);
    await animationsSettled(one.locator('main'));
    return top(one, 'h1');
  };
  try {
    return {
      login: await titleAt(await signedOut.newPage(), '/login'),
      first: await titleAt(page, '/add-data'),
      find: await titleAt(page, '/add-data?step=find'),
      import: await titleAt(page, '/add-data?step=file'),
    };
  } finally {
    await signedOut.close();
  }
}

for (const width of [320, 390])
  test(`at ${width}px, titles stand where the first page of Add data has its title, and a step with a bank's mark has its title under the mark`, async ({
    page,
    freshAccount: _account,
    browser,
  }) => {
    const titles = await titlesAt(browser, page, width);
    expect(layoutShifts(titles.login, titles.first)).toEqual([]);
    expect(layoutShifts(titles.find + MARK_ROOM, titles.import)).toEqual([]);
  });

for (const width of [1000, 1440])
  test(`at ${width}px, titles stand where the steps of Add data have theirs, while its first page keeps a lower title under a larger ribbon`, async ({
    page,
    freshAccount: _account,
    browser,
  }) => {
    const titles = await titlesAt(browser, page, width);
    expect(layoutShifts(titles.login, titles.find)).toEqual([]);
    expect(layoutShifts(titles.login, titles.import)).toEqual([]);
    expect(titles.first).toBeGreaterThan(titles.login);
  });
