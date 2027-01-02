import AxeBuilder from '@axe-core/playwright';
import {type Locator, type Page, expect, test} from '@playwright/test';
import {existsSync, readFileSync, readdirSync} from 'node:fs';

import {OFFICIAL_ADDRESSES_ID} from '@/features/support/constants';

import {UMAMI_COUNT, UMAMI_SCRIPT, countVisits} from './count-visits';
import {atUsualAndLargeText, showAt} from './screens';

const APP = 'https://app.wispmoney.com';
const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const SCREENS = [
  {width: 320, text: '100%'},
  {width: 320, text: '150%'},
  {width: 390, text: '100%'},
  {width: 390, text: '150%'},
  {width: 768, text: '100%'},
  {width: 768, text: '150%'},
  {width: 1000, text: '150%'},
  {width: 1440, text: '100%'},
  {width: 1440, text: '150%'},
];

const MISSING = '/no-such-page';
const BUSY = '/busy';
const FROM_SEARCH_ONLY = '/guides/bank-sync';
const SOURCE = 'https://github.com/wispmoney/wisp';
const HEADER = ['Product', 'Banks', 'Security', 'Pricing', 'Changelog', 'Help'];
const WEB_APP = `${import.meta.dirname}/../../web/src`;
const pages = readdirSync(`${import.meta.dirname}/../dist`, {recursive: true, encoding: 'utf8'})
  .filter((file) => file.endsWith('.html'))
  .map((file) => `/${file.replace(/(^|\/)index\.html$|\.html$/, '')}`)
  .map((path) => (path === '/404' ? MISSING : path));
const ONE_OF_EACH_KIND = [
  '/',
  '/about',
  BUSY,
  '/changelog',
  '/pricing',
  '/security',
  MISSING,
  '/guides',
  '/guides/any',
  FROM_SEARCH_ONLY,
  '/guides/ing-nl',
];

async function expectAccessible(page: Page, state: string) {
  const {violations} = await new AxeBuilder({page}).withTags(WCAG_AA).analyze();
  const failing = violations.map(({id, nodes}) => ({
    id,
    targets: nodes.map(({target}) => target.join(' ')),
  }));
  expect(failing, `axe, ${state}`).toEqual([]);
}

const misfits = (page: Page) =>
  page.evaluate(() => {
    const seen = (query: string) =>
      [...document.querySelectorAll<HTMLElement>(query)].filter((one) => one.checkVisibility());
    const wordsOf = (element: Node) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range;
    };
    const buttons = seen('[data-variant="primary"]').filter((button) => {
      const {left, right} = button.getBoundingClientRect();
      const words = wordsOf(button).getBoundingClientRect();
      return words.left - left > 40 || right - words.right > 40;
    });
    const logos = seen('[data-testid="wordmark"]').filter((logo) => {
      const picture = [...logo.children].find((one) => one.checkVisibility())!;
      return logo.offsetWidth - picture.getBoundingClientRect().width > 1;
    });
    const addresses = seen('a[href^="mailto:"]').filter((link) => {
      const address = document.createTreeWalker(link, NodeFilter.SHOW_TEXT).nextNode()!;
      return wordsOf(address).getClientRects().length > 1;
    });
    return [...buttons, ...logos, ...addresses].map((one) => one.outerHTML.slice(0, 80));
  });

async function expectButton(
  place: Page | Locator,
  {isOpen, open, soon}: {isOpen: boolean; open: string; soon: string},
) {
  if (isOpen)
    await expect(place.getByRole('link', {name: open})).toHaveAttribute('href', `${APP}/signup`);
  else await expect(place.getByRole('button', {name: soon})).toBeDisabled();
}

test('serves a page of every kind, and every page can be reached from the home page', async ({
  request,
}) => {
  expect(pages).toEqual(expect.arrayContaining(ONE_OF_EACH_KIND));
  const reached = new Set(['/']);
  for (const path of reached) {
    const html = await (await request.get(path)).text();
    for (const [, link] of html.matchAll(/<a\b[^>]*?href="(\/[^"#?]*)/g)) reached.add(link!);
  }
  expect(
    pages.filter((path) => ![MISSING, BUSY, FROM_SEARCH_ONLY].includes(path) && !reached.has(path)),
  ).toEqual([]);
});

for (const path of pages) {
  test(`${path} opens, counts the visit, links only to what exists and fits every screen`, async ({
    page,
    request,
    baseURL,
  }) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && !(path === MISSING && message.text().includes('404')))
        problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));
    const outside = await countVisits(page);

    const counted = page.waitForRequest(UMAMI_COUNT);
    const response = await page.goto(path);
    expect(response?.status()).toBe(path === MISSING ? 404 : 200);
    expect((await counted).postData()).toBe('cc647b86-6024-4fcd-8217-76997898b822');
    await page.waitForLoadState('networkidle');
    expect(outside).toEqual([UMAMI_SCRIPT, UMAMI_COUNT]);

    await expect(page).toHaveTitle(/Wisp/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.getByRole('heading', {level: 1})).toHaveCount(1);

    const links = await page
      .locator('a[href]')
      .evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
    for (const link of new Set(links.filter((href) => href.startsWith(baseURL!)))) {
      const target = await request.get(link);
      const isThisPage = new URL(link).pathname === path;
      expect(target.status(), link).toBe(isThisPage ? response?.status() : 200);
      const id = decodeURIComponent(new URL(link).hash.slice(1));
      if (id) expect(await target.text(), link).toContain(`id="${id}"`);
    }
    for (const size of SCREENS) {
      const screen = await showAt(page, size);
      const room = await page.evaluate(() => {
        const {clientWidth, scrollWidth} = document.documentElement;
        const cut = [...document.querySelectorAll('body :not(.sr-only *)')]
          .filter((element) => element.checkVisibility({visibilityProperty: true}))
          .filter((element) => {
            const {left, right, width} = element.getBoundingClientRect();
            return width > 0 && (left < -1 || right > clientWidth + 1);
          })
          .map((element) => element.outerHTML.slice(0, 80));
        return {sideways: scrollWidth - clientWidth, cut};
      });
      expect(room, screen).toEqual({sideways: 0, cut: []});
      expect(await misfits(page), screen).toEqual([]);
      if (ONE_OF_EACH_KIND.includes(path)) await expectAccessible(page, screen);
    }
    expect(problems).toEqual([]);
  });
}

test('a short title shrinks to stay on one line, and breaks at full size where it would get too small', async ({
  page,
}) => {
  await countVisits(page);
  for (const {width, lines} of [
    {width: 320, lines: 2},
    {width: 360, lines: 1},
    {width: 375, lines: 1},
    {width: 390, lines: 1},
    {width: 1000, lines: 1},
  ]) {
    await page.setViewportSize({width, height: 800});
    await page.goto(MISSING);
    const title = page.getByRole('heading', {level: 1, name: "This page doesn't exist"});
    const shown = () =>
      title.evaluate((element) => {
        const heading = element as HTMLElement;
        const {fontSize, lineHeight} = getComputedStyle(heading);
        const words = getComputedStyle(heading.lastElementChild ?? heading).fontSize;
        return {
          lines: Math.round(heading.offsetHeight / parseFloat(lineHeight)),
          isFullSize: words === fontSize,
          isReadable: parseFloat(words) >= parseFloat(fontSize) * 0.85,
        };
      });
    await expect
      .poll(shown, `${width}px`)
      .toEqual({lines, isFullSize: width !== 360 && width !== 375, isReadable: true});
  }
});

test('the focus outline of every control clears its words', async ({page}) => {
  await countVisits(page);
  for (const path of ONE_OF_EACH_KIND) {
    for (const width of [390, 1000]) {
      await page.setViewportSize({width, height: 800});
      await page.goto(path);
      const touching = await page.locator('a[href], button:enabled').evaluateAll((controls) =>
        (controls as HTMLElement[])
          .filter((control) => {
            control.closest<HTMLElement>('[popover]:not(:popover-open)')?.showPopover();
            if (!control.checkVisibility()) return false;
            control.focus({focusVisible: true} as FocusOptions);
            const own = getComputedStyle(control);
            const around = getComputedStyle(control, '::after');
            const ring = own.outlineStyle === 'none' ? around : own;
            const box = control.getBoundingClientRect();
            const side = ring === own ? 0 : -parseFloat(around.left);
            const inner = parseFloat(ring.outlineOffset);
            const words = document.createRange();
            words.selectNodeContents(control);
            const {left, right} = words.getBoundingClientRect();
            return (
              ring.outlineStyle === 'none' ||
              left - (box.left - side - inner) < 1 ||
              box.right + side + inner - right < 1
            );
          })
          .map((control) => control.outerHTML.slice(0, 90)),
      );
      expect(touching, `${path} at ${width}px`).toEqual([]);
    }
  }
});

test('on a phone the menu opens and closes by keyboard and by pressing outside it', async ({
  page,
}) => {
  await countVisits(page);
  await page.setViewportSize({width: 390, height: 800});
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', {name: 'Skip to content'});
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();

  const menu = page.getByRole('button', {name: 'Menu', exact: true});
  const close = page.getByRole('button', {name: 'Close menu'});
  const links = page.getByRole('navigation', {name: 'Menu'});
  const help = links.getByRole('link', {name: 'Help'});
  await expect(help).toBeHidden();
  await expect(menu.locator('.lucide-menu')).toBeVisible();
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(help).toBeVisible();
  await expect(close.locator('.lucide-x')).toBeVisible();
  await expect(close.locator('.lucide-menu')).toBeHidden();
  await expect(links.getByRole('link').filter({visible: true})).toHaveText(HEADER);
  for (const name of HEADER) {
    await page.keyboard.press('Tab');
    await expect(links.getByRole('link', {name})).toBeFocused();
  }
  await expectAccessible(page, 'menu open');
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(menu).toBeFocused();

  await page.keyboard.press('Enter');
  for (const _ of HEADER) await page.keyboard.press('Tab');
  await expect(help).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(help).toBeHidden();
  await expect(page.locator(':focus')).toBeInViewport();

  await menu.click();
  await expect(help).toBeVisible();
  await close.click();
  await expect(help).toBeHidden();
  await menu.click();
  await page.mouse.click(200, 700);
  await expect(help).toBeHidden();
  await expect(menu).toBeVisible();

  await menu.click();
  await links.getByRole('link', {name: 'Product'}).click();
  await expect(page).toHaveURL('/#product');
  await expect(help).toBeHidden();
  await expect(page.getByRole('heading', {name: 'Every payment, sorted.'})).toBeInViewport();
});

test('the header shows its links in one row where they fit, and in the menu where they do not', async ({
  page,
}) => {
  await countVisits(page);
  await page.goto('/');
  const header = page.getByRole('banner');
  const row = header.getByRole('navigation', {name: 'Wisp pages'});
  const menu = header.getByRole('button', {name: 'Menu', exact: true});
  for (const {fits, ...size} of [
    {width: 999, text: '100%', fits: false},
    {width: 1000, text: '100%', fits: true},
    {width: 1000, text: '150%', fits: false},
    {width: 1440, text: '100%', fits: true},
    {width: 1440, text: '150%', fits: true},
  ]) {
    const screen = await showAt(page, size);
    await expect(row, screen).toBeVisible({visible: fits});
    await expect(menu, screen).toBeVisible({visible: !fits});
    if (!fits) continue;
    await expect(row.getByRole('link')).toHaveText(HEADER);
    const ends = await header
      .locator('.site-bound > :is(a, nav, div)')
      .evaluateAll((parts) =>
        parts.map((part) => part.getBoundingClientRect()).map(({left, right}) => [left, right]),
      );
    expect(ends).toHaveLength(3);
    for (const [index, [left]] of ends.entries())
      expect(left! - (ends[index - 1]?.[1] ?? 0), screen).toBeGreaterThanOrEqual(8);
  }
});

test('the footer leads to every page, in four groups, with the words of a link on one line', async ({
  page,
}) => {
  await countVisits(page);
  await page.goto('/about');
  const groups = await page
    .getByRole('contentinfo')
    .getByRole('region')
    .evaluateAll((all) =>
      all.map((group) =>
        [...group.querySelectorAll('h2, a')].map((one) => one.textContent!.trim()),
      ),
    );
  expect(groups).toEqual([
    ['Product', 'Pricing', 'Banks', 'Log in'],
    ['Company', 'About', 'Changelog', 'Public source code'],
    ['Support', 'Help', 'Official addresses', 'Security', 'support@wispmoney.com'],
    ['Legal', 'Privacy notice', 'Terms'],
  ]);
  const links = page.getByRole('contentinfo').locator('li > a');
  for await (const screen of atUsualAndLargeText(page, [320, 390, 768, 1000, 1440])) {
    const broken = await links.evaluateAll((all) =>
      all
        .filter((link) => {
          const words = document.createRange();
          words.selectNodeContents(link);
          return (
            words.getBoundingClientRect().height > 1.9 * parseFloat(getComputedStyle(link).fontSize)
          );
        })
        .map((link) => link.textContent!.trim()),
    );
    expect(broken, screen).toEqual([]);
  }
});

for (const {width, reducedMotion} of [
  {width: 390, reducedMotion: 'no-preference'},
  {width: 390, reducedMotion: 'reduce'},
  {width: 1000, reducedMotion: 'no-preference'},
] as const) {
  test(`on a touch screen ${width}px wide, reduced motion ${reducedMotion}, every control takes presses across 44px and answers them`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      hasTouch: true,
      isMobile: true,
      reducedMotion,
      viewport: {width, height: 800},
    });
    const page = await context.newPage();
    await countVisits(page);
    for (const path of ONE_OF_EACH_KIND) {
      await page.goto(path);
      const controls = page
        .locator(path === '/' ? 'body' : 'main')
        .locator('a[href]:not(.site-skip):visible, button:enabled:visible');
      for (const control of await controls.all()) {
        await control.scrollIntoViewIfNeeded();
        const reached = await control.evaluate((element) => {
          const {left, top, width: across, height: down} = element.getBoundingClientRect();
          const [x, y] = [left + across / 2, top + down / 2];
          return [
            [0, -21],
            [0, 21],
            [-21, 0],
            [21, 0],
          ].every(([right, below]) =>
            element.contains(document.elementFromPoint(x + right!, y + below!)),
          );
        });
        const name = `${path}: ${await control.evaluate((element) => element.outerHTML.slice(0, 90))}`;
        expect(reached, name).toBe(true);
        const {x, y, width: across, height: down} = (await control.boundingBox())!;
        await page.mouse.move(x + across / 2, y + down / 2);
        await page.mouse.down();
        const isAnswered = () =>
          control.evaluate((element) => {
            const {scale, opacity} = getComputedStyle(element);
            return Number(opacity) < 1 || Number(scale) < 1;
          });
        await expect.poll(isAnswered, name).toBe(true);
        await page.mouse.move(1, 1);
        await page.mouse.up();
      }
    }
    await context.close();
  });
}

test('the sign-up and Plus buttons say what is open', async ({page}, {project}) => {
  await countVisits(page);
  await page.goto('/');
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', {name: 'Log in'})).toHaveAttribute('href', `${APP}/login`);
  const isOpen = project.name === 'open';
  const signUp = {isOpen, open: 'Sign up free', soon: 'Opening soon'};
  const getPlus = {isOpen, open: 'Get Plus', soon: 'Coming soon'};
  await expectButton(header, signUp);
  await expectButton(page, getPlus);
  if (!isOpen)
    await expect(page.locator(`a[href^="${APP}/signup"], a[href^="${APP}/demo"]`)).toHaveCount(0);

  for (const part of ['hero', 'closing'])
    await expectButton(page.locator(`section[aria-labelledby="${part}"]`), signUp);

  for (const path of ['/', '/pricing']) {
    await page.goto(path);
    const free = page.getByRole('region', {name: 'Free'});
    const plusPlan = page.getByRole('region', {name: 'Plus'});
    await expect(free).toContainText('€0');
    await expect(plusPlan).toContainText('€5.99 a month');
    await expect(plusPlan).toContainText('€59.99 a year');
    await expect(plusPlan).toContainText(
      '3 banks included. Each further bank is €2 a month or €20 a year.',
    );
    await expectButton(free, signUp);
    await expectButton(plusPlan, getPlus);
  }
  for (const question of ['cancel Plus', 'my money back', 'my data after Plus'])
    await expect(page.getByRole('heading', {name: question})).toBeVisible();

  await page.goto(BUSY);
  const main = page.getByRole('main');
  await expect(main).toContainText('Try again in a few minutes.');
  await expectButton(main, signUp);
  await expect(main.getByRole('link', {name: 'Try the demo'})).toHaveCount(isOpen ? 1 : 0);
});

test('the changelog runs from new to old, and every change has its date', async ({page}) => {
  await countVisits(page);
  await page.goto('/changelog');
  const changes = page.getByRole('main').getByRole('listitem');
  const shown = await changes.evaluateAll((all) =>
    all.map((change) => ({
      title: change.querySelector('h2')?.textContent,
      day: change.querySelector('time')?.dateTime ?? '',
      date: change.querySelector('time')?.textContent?.trim(),
    })),
  );
  expect(shown.length).toBeGreaterThan(5);
  const days = shown.map(({day}) => day);
  expect(days).toEqual(days.toSorted().toReversed());
  expect(shown.at(-1)).toMatchObject({day: '2026-11-26', date: '26 November 2026'});
  for (const {title, day} of shown) expect(day, title).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

const SECTION_TITLE = /\b(?:title|question): (?<quote>['"])(?<title>.+?)\k<quote>/g;

function leadsNowhere(link: string) {
  const {pathname, hash} = new URL(link);
  if (!existsSync(`${WEB_APP}/routes${pathname}.tsx`)) return true;
  if (!hash) return false;
  const page = readFileSync(`${WEB_APP}/features/support/components${pathname}-page.tsx`, 'utf8');
  const sections = [...page.matchAll(SECTION_TITLE)].map(({groups}) =>
    groups!
      .title!.toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),
  );
  if (page.includes('id: OFFICIAL_ADDRESSES_ID')) sections.push(OFFICIAL_ADDRESSES_ID);
  return !sections.includes(hash.slice(1));
}

test('every link into the app leads to a page and a section that exist', async ({page}) => {
  await countVisits(page);
  for (const path of pages) {
    await page.goto(path);
    const links = await page
      .locator(`a[href^="${APP}/"]`)
      .evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
    if (path === '/security')
      expect(links.map((link) => new URL(link).pathname)).toEqual(
        expect.arrayContaining(['/privacy', '/help']),
      );
    expect(links.filter(leadsNowhere), path).toEqual([]);
  }
});

test('every footer links to the public code, and only Security links to GitHub elsewhere', async ({
  page,
}) => {
  await countVisits(page);
  const linking: Record<string, string[]> = {};
  for (const path of pages) {
    await page.goto(path);
    await expect(
      page.getByRole('contentinfo').getByRole('link', {name: 'Public source code'}),
    ).toHaveAttribute('href', SOURCE);
    const links = await page
      .locator('main a[href*="github.com"]')
      .evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
    if (links.length > 0) linking[path] = links;
  }
  expect(linking).toEqual({
    '/security': [`${SOURCE}/security/advisories/new`, SOURCE],
  });
});

test('the source tag and the referring site reach the sign-up page from any page', async ({page}, {
  project,
}) => {
  test.skip(project.name !== 'open', 'a closed sign-up has no link');
  await countVisits(page);
  await page.goto(`${MISSING}?ref=example-newsletter`, {referer: 'https://news.example.com/post'});
  const header = page.getByRole('banner');
  await header.getByRole('link', {name: 'Wisp home'}).click();
  await expect(page.getByRole('heading', {level: 1})).toHaveText('See where your money goes.');
  await expect(header.getByRole('link', {name: 'Log in'})).toHaveAttribute(
    'href',
    `${APP}/login?ref=example-newsletter&referrer=news.example.com`,
  );
  const help = page.getByRole('contentinfo').getByRole('link', {name: 'Help'});
  await expect(help).toHaveAttribute(
    'href',
    `${APP}/help?ref=example-newsletter&referrer=news.example.com`,
  );
  await expect(help).toHaveAttribute('rel', 'noreferrer');
  const opened = page.waitForRequest(`${APP}/signup?**`);
  await header.getByRole('link', {name: 'Sign up free'}).click();
  const signUp = await opened;
  expect(signUp.url()).toBe(`${APP}/signup?ref=example-newsletter&referrer=news.example.com`);
  expect(signUp.headers().referer).toBeUndefined();
});

test('Try the demo opens the app with the source tag and says the visitor comes from this site', async ({
  page,
  baseURL,
}, {project}) => {
  test.skip(project.name !== 'open', 'a closed sign-up has no demo');
  await countVisits(page);
  await page.goto(`${BUSY}?ref=example-newsletter&referrer=news.example.com`);
  const opened = page.waitForRequest(`${APP}/demo?**`);
  await page.getByRole('main').getByRole('link', {name: 'Try the demo'}).click();
  const demo = await opened;
  expect(demo.url()).toBe(`${APP}/demo?ref=example-newsletter&referrer=news.example.com`);
  expect(demo.headers().referer).toBe(`${baseURL}/`);
});

test('robots, the sitemap, the security contact and the licences are served', async ({request}) => {
  const read = async (path: string) => {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    return response.text();
  };
  expect(await read('/robots.txt')).toContain('Sitemap: https://wispmoney.com/sitemap-index.xml');
  expect(await read('/sitemap-index.xml')).toContain('https://wispmoney.com/sitemap-0.xml');
  const listed = [...(await read('/sitemap-0.xml')).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, address]) => new URL(address!).pathname,
  );
  expect(listed.toSorted()).toEqual(
    pages.filter((path) => path !== MISSING && path !== BUSY).toSorted(),
  );

  const security = await read('/.well-known/security.txt');
  expect(security).toContain('Canonical: https://wispmoney.com/.well-known/security.txt');
  expect(security).toMatch(/^Contact: https:\/\/github\.com\/wispmoney\/wisp\//m);
  const expires = Date.parse(/^Expires: (.+)$/m.exec(security)![1]!);
  expect(expires - Date.now()).toBeGreaterThan(30 * 24 * 60 * 60 * 1000);

  expect(await read('/licenses/geist.txt')).toContain('SIL OPEN FONT LICENSE');
  expect(await read('/licenses/newsreader.txt')).toContain('SIL OPEN FONT LICENSE');
  expect(await read('/licenses/flag-icons.txt')).toContain('MIT License');
});

test('a slash at the end of an address leads to the page, never to another site', async ({
  request,
  baseURL,
}) => {
  const answer = (path: string) => request.get(`${baseURL}${path}`, {maxRedirects: 0});
  const slashed = await answer('/robots.txt/?ref=example-newsletter');
  expect(slashed.status()).toBe(301);
  expect(slashed.headers().location).toBe('/robots.txt?ref=example-newsletter');

  for (const path of [
    '/%5Cevil.example/',
    '/%5C%5Cevil.example/',
    '//evil.example/',
    '/%2Fevil.example/',
    '/%2F%5Cevil.example/',
    '/%09/evil.example/',
    '/%0D%0ALocation:%20https://evil.example/',
    '/.%5Cevil.example/',
    '/privacy%5C..%5C..%5Cevil.example/',
  ]) {
    const {location} = (await answer(path)).headers();
    const leadsTo = new URL(location ?? '/', baseURL);
    expect(leadsTo.origin, `${path} answers ${location}`).toBe(baseURL);
    expect(location ?? '', path).not.toMatch(/[\\\s]|^\/\//);
  }
});

test('every answer carries the security headers, and only built files are cached for good', async ({
  page,
  request,
}) => {
  await countVisits(page);
  await page.goto('/');
  const asset = await page.locator('link[rel="stylesheet"]').first().getAttribute('href');
  for (const path of ['/', MISSING, asset!, '/robots.txt', '/guides/banks.json']) {
    const headers = (await request.get(path)).headers();
    expect(headers['content-security-policy'], path).toContain("default-src 'self'");
    expect(headers['content-security-policy'], path).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['x-frame-options'], path).toBe('DENY');
    expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy'], path).toContain('camera=()');
    expect(headers['cache-control'], path).toBe(
      path === asset ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
  }
});
