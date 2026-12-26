import type {Page} from '@playwright/test';

import {UNKNOWN_TOKEN} from '../../data/auth.data';
import {expect, loginForm, signupForm, test} from '../../fixtures';
import {errorReply, worstCaseReply} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {withSearchParams} from '../../utils/url';

const WIDTHS = [320, 390, 1000, 1440];
const HEIGHT = 800;
const EMAIL = 'user@example.com';
const PASSWORD = 'example-password';
const RESET_LINK = withSearchParams('/reset-password', {token: UNKNOWN_TOKEN, email: EMAIL});

const title = (page: Page, name: string) => page.getByRole('heading', {level: 1, name});
const accepts = (page: Page, url: string) =>
  worstCaseReply(page, url, (route) => route.fulfill({status: 204}));

async function setNewPassword(page: Page) {
  await page.goto(RESET_LINK);
  await page.getByRole('textbox', {name: 'New password'}).fill(PASSWORD);
  await page.getByRole('button', {name: 'Reset password'}).click();
}

const PAGES: [name: string, open: (page: Page) => Promise<unknown>][] = [
  ['Log in to Wisp', (page) => page.goto('/login')],
  ['Create your account', (page) => page.goto('/signup')],
  [
    'Enter your code',
    async (page) => {
      await errorReply(page, '**/auth/login', {
        status: 401,
        body: {statusCode: 401, message: 'Example', code: 'two_factor_required'},
      });
      await loginForm(page).logIn(EMAIL, PASSWORD);
    },
  ],
  [
    'Check your email',
    (page) => page.goto(withSearchParams('/verify-email', {email: EMAIL, code: '123456'})),
  ],
  ['Reset your password', (page) => page.goto('/reset-password')],
  [
    'Check your email',
    async (page) => {
      await accepts(page, '**/auth/reset-password/request');
      await page.goto('/reset-password');
      await loginForm(page).email.fill(EMAIL);
      await page.getByRole('button', {name: 'Send reset link'}).click();
    },
  ],
  ['Choose a new password', (page) => page.goto(RESET_LINK)],
  [
    'Password reset successful',
    async (page) => {
      await accepts(page, '**/auth/reset-password/verify');
      await setNewPassword(page);
    },
  ],
  [
    "This link doesn't work or has expired",
    async (page) => {
      await page.unroute('**/auth/reset-password/verify');
      await setNewPassword(page);
    },
  ],
  ['Turn off this reminder?', (page) => page.goto(`/reminder-off#${UNKNOWN_TOKEN}`)],
  [
    'The reminder is off',
    async (page) => {
      await accepts(page, '**/import-reminders/unsubscribe');
      await page.getByRole('button', {name: 'Turn off reminder'}).click();
    },
  ],
];
const titleLines = (page: Page) =>
  page.locator('h1').evaluate((heading) => {
    const words = document.createRange();
    words.selectNodeContents(heading);
    return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
  });

const top = async (page: Page, part: string) =>
  Math.round((await boxOf(page.locator(part).first())).y * 10) / 10;

async function settled(page: Page, name: string) {
  await expect(title(page, name)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await animationsSettled(page.locator('main'));
}

async function formPlaces(page: Page) {
  const form = page.locator('form');
  await expect(form).toBeVisible();
  await animationsSettled(page.locator('main'));
  const parts = [
    page.locator('h1'),
    ...(await form.locator('[data-field]').all()),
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
const tops = (places: {top: number}[]) => places.map(({top: y}) => Math.round(y * 10) / 10);

test.describe('Pages for people who are not logged in', () => {
  // Playwright: page.route never sees what a service worker serves.
  test.use({serviceWorkers: 'block'});

  test('every title and right part starts at one height, with Help in the top row', async ({
    page,
  }) => {
    test.slow();
    const seen = new Map<number, Set<number>>(WIDTHS.map((width) => [width, new Set()]));
    const parts = new Set<number>();
    const lines = new Map<string, number>();
    for (const [name, open] of PAGES) {
      await open(page);
      await settled(page, name);
      await expect(page.locator('header').getByRole('link', {name: 'Help'})).toBeVisible();
      for (const width of WIDTHS) {
        await page.setViewportSize({width, height: HEIGHT});
        seen.get(width)!.add(await top(page, 'h1'));
        await expectNoHorizontalOverflow(page);
      }
      for (const width of [1000, 1440]) {
        await page.setViewportSize({width, height: HEIGHT});
        parts.add(await top(page, '.step-body'));
        lines.set(`${name} at ${width}px`, await titleLines(page));
      }
    }
    for (const [width, starts] of seen) expect([...starts], `${width}px`).toHaveLength(1);
    expect(parts.size).toBe(1);
    expect([...lines].filter(([, count]) => count > 1)).toEqual([
      ['Password reset successful at 1000px', 2],
      ["This link doesn't work or has expired at 1000px", 2],
      ["This link doesn't work or has expired at 1440px", 2],
    ]);
  });

  test('switching between login and sign-up moves no title, field, button or link', async ({
    page,
  }) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({width, height: HEIGHT});
      await page.goto('/login');
      await settled(page, 'Log in to Wisp');
      const login = tops(await formPlaces(page));
      const ribbon = await boxOf(page.locator('.ribbon-edge svg'));
      await loginForm(page).signUp.click();
      await settled(page, 'Create your account');
      expect(tops(await formPlaces(page)), `${width}px`).toEqual(login);
      expect(await boxOf(page.locator('.ribbon-edge svg'))).toEqual(ribbon);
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
        places.push(tops(await formPlaces(page)));
      }
      expect(places[1]).toEqual(places[0]);
      expect(places[0][0]).toBeLessThan(100);
    }
  });

  for (const width of [390, 1440])
    test(`login, sign-up and choosing a password keep the same gaps at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: HEIGHT});
      const gaps = [];
      for (const address of ['/login', '/signup', RESET_LINK]) {
        await page.goto(address);
        await expect(page.locator('form')).toBeVisible();
        const places = await formPlaces(page);
        const [links, button, ...fields] = places.slice(1).reverse();
        gaps.push({
          toButton: Math.round(button.top - fields[0].bottom),
          toLinks: Math.round(links.top - button.bottom),
        });
      }
      expect(gaps[0].toButton).toBe(32);
      expect(gaps).toEqual([gaps[0], gaps[0], gaps[0]]);
    });

  for (const width of [320, 390, 1440])
    test(`a failure of one line uses the room that is there at ${width}px`, async ({page}) => {
      await page.setViewportSize({width, height: HEIGHT});
      await page.goto('/login');
      const login = loginForm(page);
      const loginAtRest = tops(await formPlaces(page));
      await errorReply(page, '**/auth/login', {
        status: 401,
        body: {statusCode: 401, message: 'Example', code: 'invalid_credentials'},
      });
      await login.submitWith(EMAIL, PASSWORD);
      const refused = page.getByRole('alert').filter({hasText: 'The email or password is wrong.'});
      await expect(refused).toBeVisible();
      const [line, button] = [await boxOf(refused), await boxOf(login.submit)];
      expect(line.y + line.height).toBeLessThanOrEqual(button.y);
      expect(tops(await formPlaces(page))).toEqual(loginAtRest);

      await page.goto('/signup');
      const signUp = signupForm(page);
      const signUpAtRest = tops(await formPlaces(page));
      await signUp.signUp({email: EMAIL, password: '123'});
      await expect(page.getByText('Too short. Must be at least 8 characters.')).toBeVisible();
      expect(tops(await formPlaces(page))).toEqual(signUpAtRest);
      await errorReply(page, '**/auth/signup', {
        status: 400,
        body: {statusCode: 400, message: 'Example', code: 'disposable_email'},
      });
      await signUp.signUp({email: EMAIL});
      await expect(page.getByText("That's a disposable address.")).toBeVisible();
      expect(tops(await formPlaces(page))).toEqual(signUpAtRest);
    });

  test('at 320px a problem that does not fit beside "Forgot your password?" goes under the field', async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: HEIGHT});
    await page.goto('/login');
    const {password, submit} = loginForm(page);
    const [, , , button] = tops(await formPlaces(page));
    await loginForm(page).submitWith(EMAIL, '123');
    const problem = page.getByRole('alert').filter({hasText: 'Too short.'});
    await expect(problem).toBeVisible();
    await expect(password).toHaveAccessibleDescription('Too short. Must be at least 8 characters.');
    expect((await boxOf(problem)).y).toBeGreaterThan((await boxOf(password)).y);
    expect((await boxOf(submit)).y).toBeGreaterThan(button);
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
      await page.goBack();
      await expect(title(page, name)).toBeVisible();
      await expect(signupForm(page).email).toHaveValue(EMAIL);
    }
  });
});

test('titles stand where Add data has them: its first page on a phone, its steps on a computer', async ({
  page,
  freshAccount: _account,
  browser,
}) => {
  const signedOut = await browser.newContext({storageState: {cookies: [], origins: []}});
  try {
    const loginPage = await signedOut.newPage();
    for (const [width, address] of [
      [390, '/add-data'],
      [1440, '/add-data?step=find'],
    ] as const) {
      for (const [one, url] of [
        [page, address],
        [loginPage, '/login'],
      ] as const) {
        await one.setViewportSize({width, height: HEIGHT});
        await one.goto(url);
        await expect(one.locator('h1')).toBeVisible();
        await animationsSettled(one.locator('main'));
      }
      expect(await top(loginPage, 'h1'), `${width}px`).toBeCloseTo(await top(page, 'h1'), 0);
    }
  } finally {
    await signedOut.close();
  }
});
