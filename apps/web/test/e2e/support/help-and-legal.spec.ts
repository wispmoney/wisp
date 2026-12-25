import type {Locator, Page} from '@playwright/test';
import type {SupportBanner} from '@wisp/contracts';

import {createVerifiedAccount, expect, logIn, settingsDialog, test} from '../../fixtures';
import {
  errorReply,
  fulfillJson,
  holdRequests,
  loseConnection,
  mockApi,
  slowReplies,
} from '../../utils/api-mocks';
import {expectBankConnectionLine} from '../../utils/bank-connections';
import {
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  expectOwnFonts,
  expectTheme,
  layoutShifts,
  outside,
  storeTheme,
} from '../../utils/layout';

const BANNER = 'Imports are slow today. Your data is safe, and replies may take an extra day.';

const LONG_BANNER = `${'Some banks take longer than usual to send new transactions. '.repeat(7).trim()}\n\nYou can leave your account connected.\nNo need to import a file.`;

function mockBanner(page: Page, text: string) {
  return mockApi<SupportBanner>(page, '**/support-banner', {text});
}

const VIEWPORTS = [
  {width: 1280, openContents: async () => {}},
  {
    width: 390,
    openContents: (page: Page) =>
      page.getByText('On this page', {exact: true}).filter({visible: true}).click(),
  },
];

for (const {width, openContents} of VIEWPORTS) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`at ${width}px in ${theme}`, () => {
      test.use({viewport: {width, height: 900}});

      test('Help, the privacy notice and Terms open logged out, linked to each other, each with its contents', async ({
        page,
      }) => {
        await storeTheme(page, theme);
        await page.goto('/help');
        await expectTheme(page, theme);
        await expect(page).toHaveTitle('Help · Wisp');
        const main = page.getByRole('main');
        await expect(main.getByRole('heading', {level: 1})).toHaveText('Help');
        await expect(main).toContainText('You get a reply within 3 working days.');
        await expect(
          main.getByRole('link', {name: 'support@wispmoney.com'}).first(),
        ).toHaveAttribute('href', 'mailto:support@wispmoney.com');
        await expect(main).toContainText(
          'Wisp works in Chrome and Edge 111 or later, Firefox 128 or later, Safari 16.4 or later, and Samsung Internet 22 or later.',
        );
        await expect(main.getByRole('status')).toHaveCount(0);
        await expectOwnFonts(main);
        await expectNoHorizontalOverflow(page);

        await page
          .getByRole('navigation', {name: 'Wisp pages'})
          .getByRole('link', {name: 'Privacy notice'})
          .click();
        await expect(page).toHaveURL(/\/privacy$/);
        await expect(page).toHaveTitle('Privacy notice · Wisp');
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Privacy notice');
        await expect(page.getByRole('main')).toContainText(
          'Wisp is a trade name registered with the Dutch Chamber of Commerce (KvK) under number 42233518. Its VAT number is NL005604665B28.',
        );
        await expect(
          page
            .getByRole('navigation', {name: 'Wisp pages'})
            .getByRole('link', {name: 'Privacy notice'}),
        ).toHaveAttribute('aria-current', 'page');
        await openContents(page);
        await page
          .getByRole('link', {name: 'How long data stays', exact: true})
          .filter({visible: true})
          .click();
        await expect(page).toHaveURL(/\/privacy#how-long-data-stays$/);
        await expect(
          page.getByRole('heading', {level: 2, name: 'How long data stays'}),
        ).toBeInViewport();
        await expectNoHorizontalOverflow(page);

        await page.goto('/terms');
        await expect(page).toHaveTitle('Terms · Wisp');
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Terms');
        await expect(page.getByRole('main')).toContainText(
          'under number 42233518. Its VAT number is NL005604665B28.',
        );
        await expect(page.getByRole('main')).toContainText('You must be 18 or older');
        await expectNoHorizontalOverflow(page);
      });
    });
  }
}

const section = (page: Page, name: string) => page.getByRole('region', {name, exact: true});
const contents = (page: Page) =>
  page.getByRole('navigation', {name: 'On this page'}).filter({visible: true});
const scrollBy = (page: Page, by: number) =>
  page.evaluate(
    (by) => (document.querySelector('[data-page-scroller]') ?? window).scrollBy(0, by),
    by,
  );
const fold = (page: Page) => page.getByRole('button', {name: 'On this page'});
const openFold = (page: Page) => fold(page).click();
const expectNoFold = (page: Page) => expect(fold(page)).toBeHidden();
const enter = async (link: Locator) => {
  await link.evaluate((element: HTMLElement) => element.focus({preventScroll: true}));
  await link.page().keyboard.press('Enter');
};
const HEADER_ROOM = 120;

for (const {visitor, isSignedIn} of [
  {visitor: 'signed out', isSignedIn: false},
  {visitor: 'signed in', isSignedIn: true},
])
  test.describe(`${visitor}`, () => {
    test.beforeEach(async ({page}) => {
      if (isSignedIn) await logIn(page.request, await createVerifiedAccount(page.request));
    });

    test('one main region holds one title and one row of page links, and only a page outside the app has a logo of its own', async ({
      page,
    }) => {
      for (const [path, title] of [
        ['/help', 'Help'],
        ['/privacy', 'Privacy notice'],
        ['/terms', 'Terms'],
      ]) {
        await page.goto(path);
        const main = page.getByRole('main');
        await expect(main).toHaveCount(1);
        await expect(page.getByRole('heading', {level: 1})).toHaveText([title]);
        const pages = page.getByRole('navigation', {name: 'Wisp pages'});
        await expect(pages.getByRole('link')).toHaveText(['Help', 'Privacy notice', 'Terms']);
        await expect(pages.locator('[aria-current="page"]')).toHaveText([title]);
        await expect(main.getByRole('link', {name: 'Wisp home'})).toHaveCount(isSignedIn ? 0 : 1);
      }
    });

    for (const {width, openList} of [
      {width: 390, openList: openFold},
      {width: 1000, openList: expectNoFold},
    ])
      test(`at ${width}px, a chosen section opens at the top with the focus, and going back and forward returns to each place`, async ({
        page,
      }) => {
        await page.setViewportSize({width, height: 700});
        await page.goto('/privacy');
        const short = section(page, 'In short');
        await openList(page);
        const choose = async (name: string) => {
          await enter(contents(page).getByRole('link', {name, exact: true}));
          const chosen = section(page, name);
          await expect(chosen).toBeFocused();
          await expect.poll(async () => Math.round((await boxOf(chosen)).y)).toBeGreaterThan(0);
          await expect
            .poll(async () => Math.round((await boxOf(chosen)).y))
            .toBeLessThan(HEADER_ROOM);
        };
        const place = async () => (await boxOf(short)).y;
        const expectPlace = (at: number) =>
          expect.poll(async () => layoutShifts(at, await place())).toEqual([]);

        await scrollBy(page, 150);
        const atStart = await place();
        await choose('How long data stays');
        await expect(page).toHaveURL(/\/privacy#how-long-data-stays$/);
        const atStays = await place();
        await choose('In short');
        const atShort = await place();
        await choose('How long data stays');
        await scrollBy(page, 200);
        await choose('How long data stays');

        await page.goBack();
        await expect(page).toHaveURL(/#in-short$/);
        await expectPlace(atShort);
        await page.goBack();
        await expect(page).toHaveURL(/#how-long-data-stays$/);
        await expectPlace(atStays);
        await page.goBack();
        await expect(page).toHaveURL(/\/privacy$/);
        await expectPlace(atStart);
        await page.goForward();
        await expect(page).toHaveURL(/#how-long-data-stays$/);
        await expectPlace(atStays);

        await page.goto('/help');
        await page.goto('/privacy#how-long-data-stays');
        await expect(section(page, 'How long data stays')).toBeFocused();
        const pages = page.getByRole('navigation', {name: 'Wisp pages'});
        const left = await place();
        await enter(pages.getByRole('link', {name: 'Terms'}));
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Terms');
        await expect(page.getByRole('heading', {level: 1})).toBeInViewport();
        await page.goBack();
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Privacy notice');
        await expectPlace(left);
      });

    test('the official-addresses link in every email opens that section of Help and keeps it in place when the banner arrives late', async ({
      page,
    }) => {
      const release = await holdRequests(page, '**/support-banner', {
        then: (route) => fulfillJson<SupportBanner>(route, {text: LONG_BANNER}),
      });
      try {
        await page.goto('/help#official-addresses');
        const official = section(page, 'Is this email or link really from Wisp?');
        const heading = official.getByRole('heading');
        await expect(official).toBeFocused();
        await expect(heading).toBeInViewport({ratio: 1});
        for (const [name, href] of [
          ['wispmoney.com', 'https://wispmoney.com'],
          ['app.wispmoney.com', 'https://app.wispmoney.com'],
          ['no-reply@wispmoney.com', 'mailto:no-reply@wispmoney.com'],
          ['support@wispmoney.com', 'mailto:support@wispmoney.com'],
        ])
          await expect(official.getByRole('link', {name, exact: true})).toHaveAttribute(
            'href',
            href,
          );
        await expect(official).toContainText(
          "Wisp never asks for your bank password. You log in to your bank only on your bank's own site.",
        );
        await expectBankConnectionLine(official);

        const before = await boxOf(heading);
        release();
        await expect(page.getByRole('main').getByRole('status')).toBeVisible();
        await expect.poll(async () => (await boxOf(heading)).y - before.y).toBeLessThan(1);
        expect(Math.abs((await boxOf(heading)).y - before.y)).toBeLessThan(1);
      } finally {
        release();
      }
    });
  });

test('from 1000px the list of sections stays in view, down to its last entry in a low window', async ({
  page,
}) => {
  await page.setViewportSize({width: 1000, height: 400});
  await page.goto('/privacy');
  const list = contents(page);
  await expect(list.getByRole('link')).toHaveCount(13);
  await scrollBy(page, 2000);
  await expect(list.getByRole('link', {name: 'In short'})).toBeInViewport({ratio: 1});
  const last = list.getByRole('link', {name: 'Changes to this notice'});
  await last.focus();
  await expect(last).toBeInViewport({ratio: 0.9});
  await page.setViewportSize({width: 999, height: 400});
  await expect(fold(page)).toBeAttached();
  await expect(contents(page).getByRole('link')).toHaveCount(0);
});

test('Help appears with its banner in place, and nothing on it moves', async ({page}) => {
  await mockBanner(page, BANNER);
  await slowReplies(page, '**/support-banner', 60);
  await page.addInitScript(() => {
    const places = new Set<string>();
    Object.assign(window, {places});
    const look = () => {
      const seen = [...document.querySelectorAll('main :is(h1, h2)')].map((heading) =>
        heading.getBoundingClientRect().y.toFixed(1),
      );
      if (seen.length > 0) places.add(seen.join(' '));
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto('/help');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(BANNER);
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => [...(window as unknown as {places: Set<string>}).places]),
  ).toHaveLength(1);
});

test('without a banner, or when it cannot be read, Help leaves no room for it', async ({page}) => {
  const room = async (intro: string) => {
    const firstSection = page.getByRole('heading', {level: 2}).first();
    await expect(firstSection).toBeVisible();
    const above = await boxOf(page.getByText(intro));
    return (await boxOf(firstSection)).y - (above.y + above.height);
  };
  await page.goto('/privacy');
  const usual = await room('This notice says what Wisp stores');
  const expectNoRoom = async () => {
    await page.goto('/help');
    expect(layoutShifts(usual, await room('Each answer links to the screen'))).toEqual([]);
    await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
  };
  await expectNoRoom();
  for (const fail of [errorReply, loseConnection]) {
    await fail(page, '**/support-banner');
    await expectNoRoom();
  }
});

for (const [what, text] of [
  ['one word', 'Slow'],
  ['500 characters with line breaks', LONG_BANNER],
  ['one very long word', 'example'.repeat(70)],
  ['markup', '<b>Imports</b> are slow'],
])
  test(`a support banner of ${what} shows whole and as typed on a 320px phone, also at 150% text`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: 700});
    await mockBanner(page, text);
    await page.goto('/help');
    const banner = page.getByRole('main').getByRole('status');
    const check = async () => {
      expect((await banner.innerText()).trim()).toBe(text);
      expect(await outside(banner, 'p, svg')).toEqual([]);
      const isCut = await banner.evaluate((element) => element.scrollHeight > element.clientHeight);
      expect(isCut).toBe(false);
      await expectNoHorizontalOverflow(page);
    };
    await expect(banner).toBeVisible();
    await check();
    await atLargeText(page, check);
  });

test('a support banner the operator set shows on Help logged out', async ({page}) => {
  await mockBanner(page, BANNER);
  await page.goto('/help');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(BANNER);
});

test('a support banner the operator set shows atop the Settings sections and on Help', async ({
  page,
  freshAccount: _account,
}) => {
  await mockBanner(page, BANNER);
  await page.goto('/settings/profile');
  await expect(settingsDialog(page).root.getByRole('status').filter({hasText: BANNER})).toHaveText(
    BANNER,
  );
  await page.goto('/help');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(BANNER);
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 900}, hasTouch: true, isMobile: true});

  test('the Settings list shows the banner above its sections', async ({
    page,
    freshAccount: _account,
  }) => {
    await mockBanner(page, BANNER);
    await page.goto('/settings');
    const sections = page.getByRole('navigation', {name: 'Settings sections'});
    const banner = page.getByRole('status').filter({hasText: BANNER});
    await expect(banner).toHaveText(BANNER);
    const bannerBox = (await banner.boundingBox())!;
    const firstGroup = (await sections.getByRole('list', {name: 'Account'}).boundingBox())!;
    expect(bannerBox.y + bannerBox.height).toBeLessThanOrEqual(firstGroup.y);
    await expectNoHorizontalOverflow(page);
  });
});
