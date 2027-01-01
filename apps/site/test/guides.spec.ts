import {type APIRequestContext, type Page, expect, test} from '@playwright/test';
import {FIND_EXPORT_STEPS, OFFERED_BANKS, bankShortName} from '@wisp/contracts';

import syncList from '../src/banks/sync-list.json' with {type: 'json'};
import {countVisits} from './count-visits';

const APP = 'https://app.wispmoney.com';
const TESTED = OFFERED_BANKS.filter(
  ({status, country}) => status === 'verified' && country !== 'GB',
);
const ANY_FILE = 'Any CSV or Excel export';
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

test('a bank gets two separate answers, whether it is tested, only listed or unknown', async ({
  page,
  request,
}, {project}) => {
  const showsSync = await readsSyncList(request);
  const {search, row, status, root} = await openFinder(page);
  await expect(status).toHaveText('Examples');
  await expect(root.getByText('Bank sync · Coming soon')).toBeVisible({
    visible: showsSync && project.name === 'closed',
  });

  await search.pressSequentially('sparkasse');
  const tested = row('Sparkasse');
  await expect(tested).toHaveText(showsSync ? /Germany.*Bank sync.*Listed/ : /Germany/);
  await expect(tested.getByText('Bank sync')).toHaveCount(showsSync ? 1 : 0);
  await tested.getByRole('link', {name: 'View guide for Sparkasse'}).click();
  await expect(page).toHaveURL('/guides/sparkasse');
  await page.goBack();

  await search.fill(SYNC_ONLY);
  if (showsSync) {
    await expect(row(SYNC_ONLY).first()).toContainText('Listed');
    await expect(row(SYNC_ONLY).first()).not.toContainText(/tested|verified/i);
  }
  const files = root.getByRole('link', {name: ANY_FILE}).first();
  await expect(files).toHaveAttribute('href', '/guides/any#files');

  await search.fill('no such bank');
  await expect(root.getByText('No bank called "no such bank"')).toBeVisible();
  await expect(status).toHaveText('No bank found');
  await expect(row('Another bank').getByText('Not listed')).toHaveCount(showsSync ? 1 : 0);
  await expect(files).toBeVisible();
  await root.getByRole('button', {name: 'Clear search'}).click();
  await expect(status).toHaveText('Examples');
  await expect(search).toBeFocused();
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
    for (let stop = 0; stop < 3; stop++) await page.keyboard.press('Tab');
    await expect(picker.getByRole('combobox')).toBeFocused();
    await page.keyboard.type(asked);
    await expect(picker.getByRole('option').first()).toHaveText(/Austria.*Österreich · AT/);
    await page.keyboard.press('ArrowDown');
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
  const heights = () =>
    root
      .getByRole('listitem', {includeHidden: true})
      .first()
      .evaluate((row) => row.getBoundingClientRect().height);
  const waiting: number[] = [];
  for (const width of [390, 1440]) {
    await page.setViewportSize({width, height: 800});
    waiting.push(await heights());
  }
  const mark = root.locator('li span').first();
  await expect(mark).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  answer();
  await expect(root.getByRole('alert')).toContainText("Couldn't load the banks");
  isDown = false;
  await root.getByRole('button', {name: 'Try again'}).click();
  await expect(async () => {
    answer();
    await expect(row('bunq')).toBeVisible({timeout: 500});
  }).toPass();
  expect(await heights()).toBeCloseTo(waiting[1]!, 0);
  await page.setViewportSize({width: 390, height: 800});
  expect(await heights()).toBeCloseTo(waiting[0]!, 0);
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
    expect(toFinder, bank.id).toEqual(showsSync ? ['See whether your bank is listed'] : []);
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
    await expect(page.getByRole('main')).toContainText('Other banks work too');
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
