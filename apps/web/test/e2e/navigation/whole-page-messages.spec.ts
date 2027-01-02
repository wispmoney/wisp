import type {Page} from '@playwright/test';

import {expect, loginForm, sidebar, test, transactionList} from '../../fixtures';
import {pageCodeThrows} from '../../utils/api-mocks';
import {addHistory} from '../../utils/app-shell';
import {documentRequests} from '../../utils/documents';
import {
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {routerPaths} from '../../utils/router-paths';

const LONG_ADDRESS = `/${'an-address-nobody-made-'.repeat(12)}`;

const message = (page: Page, title: string) => {
  const main = page.getByRole('main');
  return {
    title: page.getByRole('heading', {level: 1}),
    announced: main.getByRole('status').or(main.getByRole('alert')).filter({hasText: title}),
    address: main.getByText(LONG_ADDRESS, {exact: true}),
    symbol: main.locator('img').filter({visible: true}),
    home: main.getByRole('link', {name: 'Back to Home'}),
    reload: main.getByRole('button', {name: 'Reload'}),
  };
};

test.use({serviceWorkers: 'block'});

for (const {width, at, text, theme} of [
  {width: 320, at: atLargeText, text: '150%', theme: 'light'},
  {width: 390, at: atUsualText, text: 'usual', theme: 'dark'},
  {width: 1440, at: atUsualText, text: 'usual', theme: 'light'},
] as const)
  test(`signed out at ${width}px with ${text} text, an unknown address shows the ${theme} symbol, the whole address and a way to Home`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 800});
    await storeTheme(page, theme);
    await page.goto(LONG_ADDRESS);
    await expectTheme(page, theme);
    const {title, announced, address, symbol, home} = message(page, "This page doesn't exist");
    await at(page, async () => {
      await expect(title).toHaveText("This page doesn't exist");
      await expect(announced).toBeVisible();
      await expect(address).toBeVisible();
      await expect(symbol).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
    });
    await home.press('Enter');
    await expect(loginForm(page).heading).toBeVisible();
  });

test('signed in, an unknown address shows its message in the app, whose navigation still works', async ({
  page,
  bankData,
}) => {
  await addHistory(page, bankData);
  await page.goto(LONG_ADDRESS);
  const {title, address, home} = message(page, "This page doesn't exist");
  await expect(title).toHaveText("This page doesn't exist");
  await expect(address).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await sidebar(page).item('Transactions').click();
  await expect(transactionList(page).title).toBeVisible();
  await page.goBack();
  await home.click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?|$)/);
});

test('a page that breaks says so in the app: other pages open without a reload, and Reload opens it once it works', async ({
  page,
  bankData,
}) => {
  await addHistory(page, bankData);
  const mend = await pageCodeThrows(page, '**/assets/upcoming-*.js');
  await page.goto('/');
  await expectLoaded(page);
  const documents = documentRequests(page);
  const {title, announced, home, reload} = message(page, 'This page stopped working');
  await sidebar(page).item('Upcoming').click();
  await expect(title).toHaveText('This page stopped working');
  await expect(announced).toBeVisible();

  await sidebar(page).item('Transactions').click();
  await expect(transactionList(page).title).toBeVisible();
  await sidebar(page).item('Upcoming').click();
  await expect(title).toHaveText('This page stopped working');
  await home.press('Enter');
  await expect(sidebar(page).current).toHaveText(/^Home/);
  expect(documents).toEqual([]);

  await sidebar(page).item('Upcoming').click();
  await mend();
  await reload.click();
  await expect(title).toHaveText('Upcoming');
  expect(documents).toEqual(['/upcoming']);
});

test('an error outside every page shows the same message alone, and Back to Home opens Wisp again', async ({
  page,
  freshAccount: _account,
}) => {
  const mend = await pageCodeThrows(page, '**/assets/add-data-steps-*.js');
  await page.goto('/add-data');
  const {title, symbol, reload} = message(page, 'This page stopped working');
  await expect(title).toHaveText('This page stopped working');
  await expect(symbol).toHaveCount(1);
  await expect(reload).toBeVisible();
  await expect(sidebar(page).navigation).toHaveCount(0);

  await mend();
  await page.getByRole('button', {name: 'Back to Home'}).click();
  await expect(sidebar(page).current).toHaveText(/^Home/);
});

const brandImages = (page: Page) =>
  page
    .locator('img')
    .filter({visible: true})
    .evaluateAll((images: HTMLImageElement[]) =>
      images
        .filter(({src}) => /aria-label=['"]Wisp['"]/.test(decodeURIComponent(src)))
        .map((image) => {
          const {width, height} = image.getBoundingClientRect();
          return {width, height, shape: image.naturalWidth / image.naturalHeight};
        }),
    );

const MOVES_ON_ONCE_SIGNED_IN = {
  '/login': '/login',
  '/signup': '/signup',
  '/verify-email': '/verify-email?email=user@example.com',
  '/reset-password': '/reset-password',
};
const ASKS_FIRST_ONCE_SIGNED_IN = {'/demo': '/demo'};
const ASKS_TO_LOG_IN = {
  '/': '/',
  '/transactions/': '/transactions',
  '/trends/': '/trends',
  '/trends/categories/$category': '/trends/categories/GROCERIES',
  '/upcoming/': '/upcoming',
  '/accounts/': '/accounts',
  '/stats/': '/stats',
  '/settings/preferences/': '/settings/preferences',
};
const OPENS_EITHER_WAY = {
  '/help': '/help',
  '/privacy': '/privacy',
  '/terms': '/terms',
  '/reminder-off': '/reminder-off#example-code',
};
const LIKE_PREFERENCES = 'stands in the same page as /settings/preferences';
const NOT_OPENED: Record<string, string> = {
  '/settings': 'the parent of every Settings address',
  '/settings/': LIKE_PREFERENCES,
  '/settings/appearance/': 'moves to Preferences',
  '/settings/categorization/': 'moves to Preferences',
  '/settings/data/': LIKE_PREFERENCES,
  '/settings/integrations/': LIKE_PREFERENCES,
  '/settings/notifications/': LIKE_PREFERENCES,
  '/settings/login/': LIKE_PREFERENCES,
  '/settings/profile/': 'moves to the tab that holds what the address named',
  '/settings/security/': 'moves to Login and security',
  '/add-data': 'its steps have no top bar',
  '/import': 'moves to Add data, at the bank picker',
  '/verify-email-change': "sends the link's code and moves to Settings › Login and security",
};
const EITHER_WAY = [...Object.values(OPENS_EITHER_WAY), LONG_ADDRESS];
const SIGNED_OUT = [
  ...Object.values(MOVES_ON_ONCE_SIGNED_IN),
  ...Object.values(ASKS_FIRST_ONCE_SIGNED_IN),
  ...EITHER_WAY,
];
const SIGNED_IN = [...Object.values(ASKS_TO_LOG_IN), ...EITHER_WAY];

test('every route is checked for its logo or has a reason not to be', () => {
  const listed = Object.keys({
    ...MOVES_ON_ONCE_SIGNED_IN,
    ...ASKS_FIRST_ONCE_SIGNED_IN,
    ...ASKS_TO_LOG_IN,
    ...OPENS_EITHER_WAY,
    ...NOT_OPENED,
  });
  expect(listed.sort()).toEqual(routerPaths().sort());
});

async function brandImagesOn(page: Page, paths: string[], signedIn: boolean) {
  const shown: Record<string, number> = {};
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expect(page.getByTestId('page-content')).toHaveCount(signedIn ? 1 : 0);
    shown[path] = (await brandImages(page)).length;
  }
  return shown;
}

const each = (paths: string[], count: number) =>
  Object.fromEntries(paths.map((path) => [path, count]));

for (const {width, inTopBar} of [
  {width: 390, inTopBar: 0},
  {width: 1440, inTopBar: 1},
]) {
  test(`at ${width}px, every page signed out shows the logo once`, async ({page}) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 900});
    expect(await brandImagesOn(page, SIGNED_OUT, false)).toEqual(each(SIGNED_OUT, 1));
  });

  test(`at ${width}px, no page in the app adds a logo to the top bar's`, async ({
    page,
    freshAccount: _account,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 900});
    expect(await brandImagesOn(page, SIGNED_IN, true)).toEqual(each(SIGNED_IN, inTopBar));
  });
}

test('at 320px with 150% text, the logo keeps its size on every page signed out', async ({
  page,
}) => {
  test.setTimeout(30_000);
  await page.setViewportSize({width: 320, height: 800});
  for (const path of SIGNED_OUT) {
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await atLargeText(page, async () => {
      const [{width, height, shape}] = await brandImages(page);
      expect(height, path).toBeGreaterThanOrEqual(32);
      expect(width / height, path).toBeCloseTo(shape, 1);
      await expectNoHorizontalOverflow(page);
    });
  }
});

test('at 1440px in the app, the message about a long address keeps a narrow column in the middle', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(LONG_ADDRESS);
  const {announced, address} = message(page, "This page doesn't exist");
  await expect(announced).toBeVisible();
  const {x, width} = await boxOf(address);
  expect(width).toBeLessThanOrEqual(384);
  expect(Math.abs(x + width / 2 - 720)).toBeLessThan(1);
});
