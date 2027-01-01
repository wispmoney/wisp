import {type APIRequestContext, type Page, expect, test} from '@playwright/test';
import {FIND_EXPORT_STEPS, OFFERED_BANKS, bankShortName} from '@wisp/contracts';

import syncList from '../src/banks/sync-list.json' with {type: 'json'};
import {countVisits} from './count-visits';

const APP = 'https://app.wispmoney.com';
const TESTED = OFFERED_BANKS.filter(
  ({status, country}) => status === 'verified' && country !== 'GB',
);
const ANY_BANK_STEPS = '/guides/any#files';
const SYNC_ONLY = syncList.banks.NL[0]!;

const finder = (page: Page) => {
  const root = page.locator('#finder');
  return {
    root,
    search: root.getByRole('searchbox', {name: 'Bank or country'}),
    country: root.getByRole('button', {name: /^Country/}),
    status: root.getByRole('status').last(),
    rows: root.getByRole('listitem'),
    row: (name: string) =>
      root.getByRole('listitem').filter({has: page.getByText(name, {exact: true})}),
  };
};

const readsSyncList = async (request: APIRequestContext) =>
  (await (await request.get('/guides')).text()).includes('&quot;showsSync&quot;:true');

async function openFinder(page: Page) {
  await countVisits(page);
  await page.goto('/guides');
  const parts = finder(page);
  await expect(parts.country).toBeVisible();
  return parts;
}

test('a bank works with statement files, and bank sync has an answer of its own', async ({
  page,
  request,
}, {project}) => {
  const showsSync = await readsSyncList(request);
  const inSync = project.name === 'open' ? 'Available' : 'Planned';
  const {search, row, status, root} = await openFinder(page);
  await expect(status).toHaveText('Examples');
  await expect(search).toBeFocused();
  await expect(root.getByText('Bank sync is part of Plus and is coming soon.')).toBeVisible({
    visible: showsSync && project.name === 'closed',
  });
  await expect(root.getByText('as CSV, Excel, CAMT.053, MT940 or OFX.')).toBeVisible();
  await expect(root.getByText("comes from Wisp's bank sync provider.")).toBeVisible({
    visible: showsSync,
  });

  await page.keyboard.type('sparkasse');
  const tested = row('Sparkasse');
  await expect(tested).toContainText('Works with statement files');
  await expect(tested).toContainText('Germany');
  await expect(tested.getByText(inSync)).toBeVisible({visible: showsSync});
  await tested.getByRole('link', {name: 'View guide for Sparkasse'}).click();
  await expect(page).toHaveURL('/guides/sparkasse');
  await page.goBack();

  if (showsSync) {
    await search.fill('ing bank germany');
    await expect(row('ING').getByText('Not available')).toBeVisible();
    await search.fill(SYNC_ONLY);
    const untested = row(SYNC_ONLY).first();
    await expect(untested.getByText(inSync)).toBeVisible();
    await expect(untested).not.toContainText(/tested|verified/i);
    await expect(untested.getByRole('link', {name: `See how for ${SYNC_ONLY}`})).toHaveAttribute(
      'href',
      ANY_BANK_STEPS,
    );
  }
});

test('a search that finds no bank offers the closest names, or says what works in that country', async ({
  page,
  request,
}) => {
  const showsSync = await readsSyncList(request);
  const {search, country, row, rows, status, root} = await openFinder(page);
  const steps = root.getByRole('link', {name: 'See how to get a file'});

  await search.fill('rabobnk');
  await expect(root.getByText('No bank called "rabobnk"')).toBeVisible();
  await expect(status).toHaveText('No bank found. Did you mean Rabobank?');
  await expect(rows).toHaveCount(0);
  await expect(root.getByText('Did you mean Rabobank?', {exact: true})).toBeVisible();
  await expect(root.getByText('can still work, with a CSV or Excel export.')).toBeVisible();
  await expect(steps).toHaveAttribute('href', ANY_BANK_STEPS);
  await root.getByRole('button', {name: 'Rabobank'}).click();
  await expect(search).toHaveValue('Rabobank');
  await expect(search).toBeFocused();
  await expect(row('Rabobank')).toBeVisible();

  await search.fill('united');
  const three = 'Did you mean United Arab Emirates, United Kingdom or United States?';
  await expect(root.getByText(three, {exact: true})).toBeVisible();
  await expect(status).toHaveText(`No bank found. ${three}`);

  const none = showsSync ? 'No bank sync' : 'No tested banks yet';
  const inSwitzerland = `${none} in Switzerland`;
  for (const asked of ['Switzerland', 'zwitserland', 'CH']) {
    await search.fill(asked);
    await expect(status, asked).toHaveText(inSwitzerland);
    await expect(root.getByText('Statement files still work.')).toBeVisible();
    await expect(steps).toBeVisible();
  }

  await search.fill('Uruguay');
  await expect(status).toHaveText(`${none} in Uruguay`);

  await country.click();
  await page
    .getByRole('dialog')
    .getByRole('option', {name: /^Netherlands/})
    .click();
  await search.fill('Revolut Switzerland');
  await expect(status).toHaveText(inSwitzerland);
  await search.fill('Germany');
  await expect(root.getByText('No bank called "Germany" in the Netherlands')).toBeVisible();
  await root.getByRole('button', {name: 'Search all countries'}).click();
  await expect(country).toHaveText('All countries');
  await expect(rows.first()).toContainText('Germany');

  await search.fill('no such bank');
  await expect(status).toHaveText('No bank found');
  await expect(rows).toHaveCount(0);
  await expect(steps).toBeVisible();
  await root.getByRole('button', {name: 'Clear search'}).click();
  await expect(status).toHaveText('Examples');
  await expect(search).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({hasTouch: true, isMobile: true});

  test('whole results fit the first screen of a phone, whose keyboard stays closed', async ({
    page,
  }) => {
    for (const [width, height, count] of [
      [390, 844, 3],
      [320, 640, 2],
    ] as const) {
      await page.setViewportSize({width, height});
      const {rows, status, search} = await openFinder(page);
      await expect(status).toHaveText('Examples');
      await expect(search).not.toBeFocused();
      await page.evaluate(() => document.fonts.ready);
      await expect(rows.first().getByTestId('account-bank-logo')).toBeVisible();
      const box = (await rows.nth(count - 1).boundingBox())!;
      expect(box.y + box.height, `${width} px`).toBeLessThanOrEqual(height);
    }
  });
});

test('a country is found by its name, its own name and its code, all by keyboard', async ({
  page,
  request,
}) => {
  test.skip(!(await readsSyncList(request)), 'the list has too few banks to page through');
  const {search, country, status, rows, root} = await openFinder(page);
  for (const asked of ['Sweden', 'sverige', 'SE']) {
    await search.fill(asked);
    await expect(rows.first(), asked).toContainText('Handelsbanken');
    await expect(rows.nth(1), asked).toContainText('Nordea');
  }
  await search.fill('');

  for (const asked of ['Austria', 'osterreich', 'AT']) {
    await search.focus();
    await page.keyboard.press('Tab');
    await expect(country).toBeFocused();
    await page.keyboard.press('Enter');
    const picker = page.getByRole('dialog', {name: 'Country'});
    await expect(picker).toBeVisible();
    await expect(picker.getByRole('combobox')).toBeFocused();
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await expect(picker.getByRole('option').nth(1)).toBeVisible();
    await page.keyboard.press('Backspace');
    await page.keyboard.type(asked);
    await expect(picker.getByRole('option')).toHaveText(/Austria.*Österreich · AT/);
    await picker.getByRole('combobox').dispatchEvent('keydown', {key: 'Enter', isComposing: true});
    await expect(picker).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(picker.getByRole('button', {name: 'Clear search'})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(picker.getByRole('option').nth(1)).toBeVisible();
    await expect(picker.getByRole('combobox')).toBeFocused();
    await page.keyboard.type(asked);
    await expect(picker.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await expect(country, asked).toHaveText('Austria');
    await expect(country).toBeFocused();
  }
  await expect(status).toHaveText(/^\d{3} banks$/);
  await expect(rows).toHaveCount(5);
  const first = await rows.first().textContent();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(root.getByRole('button', {name: 'Next banks'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(root.getByText(/^2 of \d+$/)).toBeVisible();
  await expect(rows.first()).not.toHaveText(first!);
});

test('while the list loads the finder says so, and a failed list can be tried again', async ({
  page,
}, {project}) => {
  test.skip(project.name !== 'closed', 'the same in every image');
  await countVisits(page);
  let answer = () => {};
  let isDown = true;
  await page.route('**/guides/banks.json', async (route) => {
    await new Promise<void>((resolve) => (answer = resolve));
    return isDown ? route.fulfill({status: 503}) : route.continue();
  });
  await page.goto('/guides');
  const {search, root, row, country} = finder(page);
  await expect(country).toBeVisible();
  await search.fill('bunq');
  await expect(root.getByText('Loading banks')).toBeVisible();
  const first = root.getByRole('listitem', {includeHidden: true}).first();
  const places = async () => {
    const measured: number[][] = [];
    for (const width of [1440, 390, 320])
      for (const size of ['100%', '150%']) {
        await page.setViewportSize({width, height: 800});
        await page.evaluate((text) => (document.documentElement.style.fontSize = text), size);
        const {y, height} = (await first.boundingBox())!;
        measured.push([Math.round(y + (await page.evaluate(() => scrollY))), Math.round(height)]);
      }
    return measured;
  };
  await page.evaluate(() => document.fonts.ready);
  const waiting = await places();
  const separator = (part: HTMLElement) => getComputedStyle(part, '::before').visibility;
  expect(await root.locator('.finder-sync').first().evaluate(separator)).toBe('hidden');
  const mark = root.locator('li span > span').first();
  await expect(mark).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  answer();
  await expect(root.getByRole('alert')).toContainText("Couldn't load the banks");
  isDown = false;
  await root.getByRole('button', {name: 'Try again'}).click();
  await expect(async () => {
    answer();
    await expect(row('bunq')).toBeVisible({timeout: 500});
  }).toPass();
  expect(await places()).toEqual(waiting);
  await search.fill('sparkasse');
  await expect(root.getByText(/^1 of \d+$/)).toBeVisible();
  const tops = (all: number[][]) => all.map(([top]) => top);
  expect(tops(await places())).toEqual(tops(waiting));
});

test('a row keeps its first line level, and the count of banks stays whole with large text', async ({
  page,
  request,
}) => {
  test.skip(!(await readsSyncList(request)), 'the list has too few banks to page through');
  const {search, status, rows} = await openFinder(page);
  await page.setViewportSize({width: 1440, height: 800});
  await page.evaluate(() => document.fonts.ready);
  const baselines = await rows.first().evaluate((row) =>
    ['.finder-name', '.finder-files .self-baseline', '.finder-sync'].map((part) => {
      const mark = document.createElement('span');
      mark.style.display = 'inline-block';
      row.querySelector(part)!.append(mark);
      const {bottom} = mark.getBoundingClientRect();
      mark.remove();
      return bottom;
    }),
  );
  for (const line of baselines) expect(Math.abs(line - baselines[0]!)).toBeLessThan(1);

  await page.setViewportSize({width: 320, height: 640});
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'));
  await search.fill('germany');
  await expect(status).toHaveText(/^\d{4} banks$/);
  const lines = await status.evaluate((count) => {
    const words = document.createRange();
    words.selectNodeContents(count);
    return new Set([...words.getClientRects()].map(({top}) => top)).size;
  });
  expect(lines).toBe(1);
});

test('every tested bank has a guide with its own title and all its steps, and no other bank has one', async ({
  page,
  request,
}, {project}) => {
  const showsSync = await readsSyncList(request);
  const titles = new Set<string>();
  for (const bank of TESTED) {
    const response = await request.get(`/guides/${bank.id}`);
    expect(response.status(), bank.id).toBe(200);
    const {title, text, toFinder} = await page.evaluate(
      (html) => {
        const guide = new DOMParser().parseFromString(html, 'text/html');
        const links = [...guide.querySelectorAll('a[href="/guides#finder"]')];
        return {
          title: guide.title,
          text: guide.querySelector('main')!.textContent,
          toFinder: links.map((link) => link.textContent.trim()),
        };
      },
      await response.text(),
    );
    const {website = [], app = [], either = [], unstated = [], file} = bank.exportSteps;
    const own = [...website, ...app, ...either, ...unstated];
    const steps = bank.exportSteps.unconfirmed ? FIND_EXPORT_STEPS : own;
    for (const words of [...steps, file, bankShortName(bank)])
      expect(text, bank.id).toContain(words);
    expect(text.includes(`Choose this file: ${file}.`), bank.id).toBe(
      bank.exportSteps.unconfirmed === true,
    );
    expect(text.includes('menu may differ'), bank.id).toBe(bank.exportSteps.unconfirmed === true);
    expect(text, bank.id).not.toContain('[object');
    expect(toFinder, bank.id).toEqual(showsSync ? ['See whether your bank has bank sync'] : []);
    expect(text.includes('Plus costs €5.99 a month.'), bank.id).toBe(project.name === 'open');
    titles.add(title);
  }
  expect(titles.size).toBe(TESTED.length);
  expect((await request.get('/guides/ing-at')).status(), 'a closed bank').toBe(404);

  const published = (await (await request.get('/guides/banks.json')).json()) as {
    name: string;
    country: string | null;
    guide?: string;
  }[];
  const guides = new Set(published.flatMap(({guide}) => guide ?? []));
  expect([...guides].toSorted()).toEqual(TESTED.map(({id}) => id).toSorted());
  expect(published.filter(({country}) => country === 'GB')).toEqual([]);
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const listed = [...sitemap.matchAll(/\/guides\/([\w-]{3,})</g)].map(([, id]) => id!);
  expect(listed.filter((id) => id !== 'any').toSorted()).toEqual([...guides].toSorted());
});

test('every country page lists exactly its tested banks', async ({page}) => {
  await countVisits(page);
  for (const place of new Set(TESTED.map(({country}) => country))) {
    await page.goto(`/guides/${place?.toLowerCase() ?? 'any'}`);
    const links = await page
      .getByRole('main')
      .getByRole('list')
      .locator('a')
      .evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).pathname));
    const own = TESTED.filter(({country}) => country === place);
    expect(links.toSorted(), String(place)).toEqual(own.map(({id}) => `/guides/${id}`).toSorted());
    await expect(page.getByRole('main')).toContainText(/ (banks|country)\. Other banks work too\./);
    await expect(page.getByRole('main')).toContainText('Wisp is not affiliated with them.');
  }
});

test('sign-up from a guide says it came from a guide, or from where the visitor came', async ({
  page,
}, {project}) => {
  test.skip(project.name !== 'open', 'a closed sign-up has no link');
  await countVisits(page);
  await page.goto('/guides/ing-nl');
  const signUp = page.getByRole('main').getByRole('link', {name: 'Sign up free'});
  await expect(signUp).toHaveAttribute('href', `${APP}/signup?ref=guide`);
  await page.goto('/guides?ref=example-newsletter');
  const {search, root} = finder(page);
  await search.fill('bunq');
  await root.getByRole('link', {name: 'View guide for bunq'}).click();
  await expect(signUp).toHaveAttribute('href', `${APP}/signup?ref=example-newsletter`);
});
