import type {Locator, Page} from '@playwright/test';
import {SUPPORT_BANNER_MAX_LENGTH, type SupportBanner} from '@wisp/contracts';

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
import {nextFrames} from '../../utils/bank-refresh';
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

const LONG_BANNER = 'You can leave your account connected.\n\nNo need to import a file.\n'.padEnd(
  SUPPORT_BANNER_MAX_LENGTH,
  'Some banks take longer than usual. ',
);

function mockBanner(page: Page, text: string) {
  return mockApi<SupportBanner>(page, '**/support-banner', {text});
}

const fold = (page: Page) => page.getByRole('button', {name: 'On this page'});
const openFold = (page: Page) => fold(page).click();
const expectNoFold = (page: Page) => expect(fold(page)).toBeHidden();

const VIEWPORTS = [
  {width: 1280, openContents: expectNoFold},
  {width: 390, openContents: openFold},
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
const sectionLink = (page: Page, name: string) =>
  contents(page).getByRole('link', {name, exact: true});
const pageLink = (page: Page, name: string) =>
  page.getByRole('navigation', {name: 'Wisp pages'}).getByRole('link', {name, exact: true});
const expectAtTop = async (page: Page, name: string) => {
  const chosen = section(page, name);
  await expect(chosen).toBeFocused();
  await expect.poll(async () => (await boxOf(chosen)).y).toBeGreaterThan(0);
  await expect.poll(async () => (await boxOf(chosen)).y).toBeLessThan(HEADER_ROOM);
};
const focusInPlace = (target: Locator) =>
  target.evaluate((element: HTMLElement) => element.focus({preventScroll: true}));
const enter = async (link: Locator) => {
  await focusInPlace(link);
  await link.page().keyboard.press('Enter');
};
const HEADER_ROOM = 120;
const FOCUS_ROOM = 8;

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

    for (const {width, openContents} of VIEWPORTS)
      test(`at ${width}px, a chosen section opens at the top with the focus, and going back and forward returns to the place and the link that were left`, async ({
        page,
      }) => {
        await page.setViewportSize({width, height: 700});
        await page.goto('/help');
        await enter(pageLink(page, 'Privacy notice'));
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Privacy notice');
        await openContents(page);
        const place = async () => (await boxOf(section(page, 'In short'))).y;
        const choose = async (name: string) => {
          await enter(sectionLink(page, name));
          await expectAtTop(page, name);
        };
        const expectLeft = async (hash: string, at: number, focused: Locator) => {
          await expect.poll(() => new URL(page.url()).hash).toBe(hash);
          await expect.poll(async () => layoutShifts(at, await place())).toEqual([]);
          await expect(focused).toBeFocused();
        };
        const stays = section(page, 'How long data stays');

        const atStart = await place();
        await choose('How long data stays');
        const atStays = await place();
        await choose('In short');
        await scrollBy(page, 300);
        await nextFrames(page);
        const atShort = await place();
        await choose('How long data stays');
        await scrollBy(page, 200);
        await choose('How long data stays');
        await expect.poll(async () => layoutShifts(atStays, await place())).toEqual([]);

        await page.goBack();
        await expectLeft('#in-short', atShort, sectionLink(page, 'How long data stays'));
        await page.goForward();
        await expectLeft('#how-long-data-stays', atStays, stays);
        await page.keyboard.press('Tab');
        await expect(section(page, 'Your rights').getByRole('link').first()).toBeFocused();
        await page.goBack();
        await expectLeft('#in-short', atShort, sectionLink(page, 'How long data stays'));
        await page.goBack();
        await expectLeft('#how-long-data-stays', atStays, sectionLink(page, 'In short'));
        await page.goBack();
        await expectLeft('', atStart, sectionLink(page, 'How long data stays'));

        await choose('How long data stays');
        const topOfStays = (await boxOf(stays)).y;
        await scrollBy(page, 120);
        await nextFrames(page);
        await enter(pageLink(page, 'Terms'));
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Terms');
        await expect(page.getByRole('heading', {level: 1})).toBeInViewport();
        const expectReading = async () => {
          await expect(page).toHaveURL(/\/privacy#how-long-data-stays$/);
          await expect
            .poll(async () => layoutShifts(topOfStays - 120, (await boxOf(stays)).y))
            .toEqual([]);
        };
        await page.goBack();
        await expectReading();
        await expect(pageLink(page, 'Terms')).toBeFocused();
        await page.goBack();
        await expect(page).toHaveURL(/\/privacy$/);
        await page.goBack();
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Help');
        await expect(pageLink(page, 'Privacy notice')).toBeFocused();
        await page.goForward();
        await expect(page).toHaveURL(/\/privacy$/);
        await expect(
          sectionLink(page, 'How long data stays').or(fold(page)).filter({visible: true}),
        ).toBeFocused();
        await page.goForward();
        await expectReading();
        await expect(pageLink(page, 'Terms')).toBeFocused();
      });

    test('the support address in the footer has the focus again after going back, not the same address in a section', async ({
      page,
    }) => {
      await page.goto('/help');
      const address = page.getByRole('main').getByRole('link', {name: 'support@wispmoney.com'});
      await address.last().evaluate((link) => {
        link.addEventListener('click', (event) => event.preventDefault());
      });
      await enter(address.last());
      await page.evaluate(() => {
        window.location.hash = 'i-forgot-my-password';
      });
      await expectAtTop(page, 'I forgot my password');
      await page.goBack();
      await expect(address.last()).toBeFocused();
    });

    for (const {width, openContents} of VIEWPORTS)
      test(`at ${width}px, going forward to a section after a reload opens it at the top with the focus`, async ({
        page,
      }) => {
        await page.setViewportSize({width, height: 700});
        await page.goto('/privacy');
        await openContents(page);
        await enter(sectionLink(page, 'How long data stays'));
        await expectAtTop(page, 'How long data stays');
        await page.goBack();
        await expect(page).toHaveURL(/\/privacy$/);
        await page.reload();
        await expect(page.getByRole('heading', {level: 1})).toBeInViewport();
        await page.goForward();
        await expect(page).toHaveURL(/#how-long-data-stays$/);
        await nextFrames(page);
        await expectAtTop(page, 'How long data stays');
      });

    test('an address changed by hand opens its section with the focus, and one without a section changes nothing', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/help');
      await enter(sectionLink(page, 'I forgot my password'));
      await expectAtTop(page, 'I forgot my password');
      await page.evaluate(() => {
        window.location.hash = 'my-file-couldn-t-be-read';
      });
      await expectAtTop(page, "My file couldn't be read");
      await page.evaluate(() => {
        window.location.hash = 'a/b';
      });
      await expect(page).toHaveURL(/#a\/b$/);
      await nextFrames(page);
      await expectAtTop(page, "My file couldn't be read");
      expect(errors).toEqual([]);
    });

    test('the official-addresses link in every email opens that section of Help', async ({
      page,
    }) => {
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
        await expect(official.getByRole('link', {name, exact: true})).toHaveAttribute('href', href);
      await expect(official).toContainText(
        "Wisp never asks for your bank password. To connect a bank, Enable Banking's page opens first and takes you to your bank.",
      );
      await expectBankConnectionLine(official);
    });

    for (const width of [390, 1280])
      for (const {address, name, late, typefaces} of [
        {
          address: '/help#i-forgot-my-password',
          name: 'I forgot my password',
          late: 'the banner and the typefaces arrive',
          typefaces: ['**/*.woff2'],
        },
        {
          address: '/help#official-addresses',
          name: 'Is this email or link really from Wisp?',
          late: 'the banner arrives',
          typefaces: [],
        },
        {
          address: '/privacy#how-long-data-stays',
          name: 'How long data stays',
          late: 'the typefaces arrive',
          typefaces: ['**/*.woff2'],
        },
      ])
        test(`at ${width}px, ${address} stays in place when ${late} late`, async ({page}) => {
          await page.setViewportSize({width, height: 800});
          const releases = [
            await holdRequests(page, '**/support-banner', {
              then: (route) => fulfillJson<SupportBanner>(route, {text: LONG_BANNER}),
            }),
            ...(await Promise.all(typefaces.map((url) => holdRequests(page, url)))),
          ];
          const release = () => releases.forEach((one) => one());
          try {
            await page.goto(address, {waitUntil: 'commit'});
            const opened = section(page, name);
            await expect(opened).toBeFocused();
            const place = async () => (await boxOf(opened)).y;
            const before = await place();
            release();
            await page.waitForFunction(() =>
              ['Geist Variable', 'Newsreader Variable'].every((family) =>
                [...document.fonts].some(
                  (font) => font.family.includes(family) && font.status === 'loaded',
                ),
              ),
            );
            await expect(
              page.getByRole('status').filter({hasText: 'You can leave your account connected.'}),
            ).toHaveCount(address.startsWith('/help') ? 1 : 0);
            await nextFrames(page);
            expect(Math.abs((await place()) - before)).toBeLessThan(2);
          } finally {
            release();
          }
        });

    for (const {width, height} of [
      {width: 1000, height: 800},
      {width: 1280, height: 720},
    ])
      test(`at ${width} by ${height}px and 150% text, the list of sections scrolls to its whole last entry`, async ({
        page,
      }) => {
        await page.setViewportSize({width, height});
        await page.goto('/privacy');
        await expect(contents(page)).toBeVisible();
        await atLargeText(page, async () => {
          await scrollBy(page, 2000);
          const last = sectionLink(page, 'Changes to this notice');
          await last.focus();
          await expect(last).toBeInViewport({ratio: 0.97});
          const {y, height: tall} = await boxOf(last);
          expect(y + tall + FOCUS_ROOM).toBeLessThanOrEqual(height);
        });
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

for (const {width, isTouch, passes, open} of [
  {width: 390, isTouch: true, passes: ['Login and security'], open: (link: Locator) => link.tap()},
  {
    width: 390,
    isTouch: false,
    passes: ['Login and security'],
    open: (link: Locator) => link.press('Enter'),
  },
  {width: 1440, isTouch: false, passes: [], open: (link: Locator) => link.press('Enter')},
])
  test.describe(`at ${width}px by ${isTouch ? 'touch' : 'keyboard'}`, () => {
    test.use({viewport: {width, height: 700}, hasTouch: isTouch});

    for (const {address, name, wheel} of [
      {
        address: '/help#someone-else-may-have-logged-in',
        name: 'Someone else may have logged in',
        wheel: 10,
      },
      {
        address: '/help#official-addresses',
        name: 'Is this email or link really from Wisp?',
        wheel: -400,
      },
    ])
      test(`Settings opened over ${address} closes to the same place and link`, async ({
        page,
        freshAccount: _account,
      }) => {
        await page.goto(address);
        await expect(section(page, name)).toBeFocused();
        const link = section(page, 'Someone else may have logged in').getByRole('link');
        await page.mouse.move(width / 2, 300);
        await expect(async () => {
          await page.mouse.wheel(0, wheel);
          await expect(link).toBeInViewport({ratio: 1, timeout: 200});
        }).toPass({intervals: [50]});
        const settings = settingsDialog(page);
        const escape = async () => {
          for (const left of passes) {
            await page.keyboard.press('Escape');
            await expect(settings.section(left)).toBeFocused();
          }
          await page.keyboard.press('Escape');
        };
        for (const close of [escape, () => page.goBack()]) {
          await expect(async () => {
            const {y} = await boxOf(link);
            await nextFrames(page);
            expect((await boxOf(link)).y).toBe(y);
          }).toPass();
          const before = (await boxOf(link)).y;
          await open(link);
          await expect(settings.root).toBeVisible();
          await close();
          await expect(settings.root).toBeHidden();
          await expect(page).toHaveURL(new RegExp(`${address}$`));
          await expect(link).toBeFocused();
          await expect.poll(async () => layoutShifts(before, (await boxOf(link)).y)).toEqual([]);
        }
        await page.goForward();
        await expect(settings.root).toBeVisible();
        await expect(settings.root.getByRole('heading', {level: 1})).toBeFocused();
      });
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

test('the Privacy notice and Terms fit a 320px phone, also at 150% text', async ({page}) => {
  await page.setViewportSize({width: 320, height: 700});
  for (const path of ['/privacy', '/terms']) {
    await page.goto(path);
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await atLargeText(page, () => expectNoHorizontalOverflow(page));
  }
});

test('a support banner the operator set shows atop the Settings sections and on Help', async ({
  page,
  freshAccount: _account,
}) => {
  await mockBanner(page, BANNER);
  await page.goto('/settings/preferences');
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
