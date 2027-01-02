import {type APIRequestContext, type Page, expect, test} from '@playwright/test';
import {FIND_EXPORT_STEPS, OFFERED_BANKS, bankShortName} from '@wisp/contracts';

import type {FinderBank} from '../src/banks/finder-banks';
import syncList from '../src/banks/sync-list.json' with {type: 'json'};
import {countVisits} from './count-visits';

const APP = 'https://app.wispmoney.com';
const TESTED = OFFERED_BANKS.filter(
  ({status, country}) => status === 'verified' && country !== 'GB',
);
const SYNC_ONLY = syncList.banks.NL[0]!;
const BOTH = 'Bank sync and statement files';
const FILES_WORK = 'You can add any bank with statement files, in any country.';

const finder = (page: Page) => {
  const root = page.locator('#finder');
  return {
    root,
    search: root.getByRole('searchbox', {name: 'Bank or country'}),
    status: root.getByRole('status').last(),
    rows: root.getByRole('link'),
    row: (name: string) =>
      root.getByRole('link').filter({has: page.getByText(name, {exact: true})}),
  };
};

const readsSyncList = async (request: APIRequestContext) =>
  (await (await request.get('/guides')).text()).includes('&quot;showsSync&quot;:true');

async function openFinder(page: Page) {
  await countVisits(page);
  await page.goto('/guides');
  return finder(page);
}

test('every tested bank is on the page, and a search finds the others with how each can be added', async ({
  page,
  request,
}) => {
  const showsSync = await readsSyncList(request);
  const {search, row, rows, status, root} = await openFinder(page);
  await expect(rows.first()).toBeVisible();
  const links = await rows.evaluateAll((all) =>
    all.map((link) => (link as HTMLAnchorElement).pathname),
  );
  expect(links.toSorted()).toEqual(TESTED.map(({id}) => `/guides/${id}`).toSorted());
  const unlisted = page.getByRole('heading', {name: "Your bank isn't listed?"});
  await expect(unlisted).toBeVisible();

  await search.fill('sparkasse');
  await expect(row('Sparkasse')).toContainText('Germany');
  await expect(root.getByText(/^Germany/).first()).toBeVisible();
  await row('Sparkasse').click({position: {x: 300, y: 20}});
  await expect(page).toHaveURL('/guides/sparkasse');
  await page.goBack();

  if (showsSync) {
    await search.fill('ing bank germany');
    await expect(row('ING')).toContainText('Germany · Statement files');
    await search.fill(`${SYNC_ONLY} netherlands`);
    await expect(row(SYNC_ONLY).first()).toContainText(`Netherlands · ${BOTH}`);
    await expect(row(SYNC_ONLY).first()).toHaveAttribute('href', '/guides/bank-sync');
    for (const asked of ['Sweden', 'sverige', 'SE']) {
      await search.fill(asked);
      await expect(rows.first(), asked).toContainText('Handelsbanken');
    }
    await search.fill('germany');
    await expect(status).toHaveText(/^\d{3,4} banks$/);
    await expect(rows).toHaveCount(10);
    await root.getByRole('button', {name: 'Show more banks'}).press('Enter');
    await expect(rows).toHaveCount(20);
    await expect(rows.nth(10)).toBeFocused();
  } else await expect(root.getByText(BOTH)).toHaveCount(0);
});

test('the homepage finds the same banks as the guides, leaves the focus alone, and shows bank logos only with the bank sync list', async ({
  page,
  request,
}) => {
  const answerFor = async (path: string, asked: string) => {
    await page.goto(path);
    const {search, root, rows} = finder(page);
    await search.fill(asked);
    await expect(rows.first()).toBeVisible();
    await expect(root.getByRole('status').last()).not.toBeEmpty();
    return root.innerText();
  };
  await countVisits(page);
  await page.goto('/');
  await expect(finder(page).rows).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  await expect(finder(page).search).not.toBeFocused();
  const withLogo = page.getByRole('region', {name: 'All your banks'}).locator('li a:has(img)');
  await expect(withLogo).toHaveText(
    (await readsSyncList(request))
      ? [
          'ING',
          'Deutsche Bank',
          'UniCredit',
          'Crédit Agricole',
          'KBC',
          'Nordea',
          'Santander',
          'Rabobank',
          'Raiffeisen',
          'bunq',
        ]
      : [],
  );
  for (const asked of ['ing', 'sweden', 'no such bank'])
    expect(await answerFor('/', asked), asked).toBe(await answerFor('/guides', asked));

  await page.goto('/');
  await finder(page).search.fill('sparkasse');
  await finder(page).row('Sparkasse').press('Enter');
  await expect(page).toHaveURL('/guides/sparkasse');
});

test('a search that finds no bank offers the closest names, or says what works in that country', async ({
  page,
  request,
}) => {
  const none = (await readsSyncList(request)) ? 'No bank sync' : 'No tested banks yet';
  const {search, row, rows, status, root} = await openFinder(page);
  const steps = root.getByRole('link', {name: 'See how to get a file'});

  await search.fill('rabobnk');
  await expect(root.getByText('rabobnk')).toBeVisible();
  await expect(status).toHaveText('No bank found. Did you mean Rabobank?');
  await expect(root.getByText(FILES_WORK)).toBeVisible();
  await expect(steps).toHaveAttribute('href', '/guides/any');
  await expect(page.getByRole('heading', {name: "Your bank isn't listed?"})).toBeHidden();
  await root.getByRole('button', {name: 'Rabobank'}).click();
  await expect(search).toHaveValue('Rabobank');
  await expect(search).toBeFocused();
  await expect(row('Rabobank')).toBeVisible();

  await search.fill('united');
  await expect(status).toHaveText(
    'No bank found. Did you mean United Arab Emirates, United Kingdom or United States?',
  );
  for (const asked of ['Switzerland', 'zwitserland', 'CH']) {
    await search.fill(asked);
    await expect(status, asked).toHaveText(`${none} in Switzerland`);
    await expect(root.getByText(FILES_WORK)).toBeVisible();
    await expect(steps).toBeVisible();
  }

  await search.fill('no such bank');
  await expect(status).toHaveText('No bank found');
  await expect(rows).toHaveCount(1);
  await root.getByRole('button', {name: 'Clear search'}).click();
  await expect(status).toBeEmpty();
  await expect(search).toBeFocused();
  await expect(row('Rabobank')).toBeVisible();
});

test('while the list loads its rows wait in place, and a failed list can be tried again', async ({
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
  const {search, root, row, status} = finder(page);
  await expect(async () => {
    await search.fill('');
    await search.fill('sparkasse');
    await expect(status).toHaveText('Loading banks', {timeout: 500});
  }).toPass();
  const first = root.locator('li').first();
  const places = async () => {
    const measured: number[][] = [];
    for (const width of [1440, 390]) {
      await page.setViewportSize({width, height: 800});
      const {y, height} = (await first.boundingBox())!;
      measured.push([Math.round(y + (await page.evaluate(() => scrollY))), Math.round(height)]);
    }
    return measured;
  };
  await page.evaluate(() => document.fonts.ready);
  const waiting = await places();
  answer();
  await expect(root.getByRole('alert')).toContainText("Couldn't load the banks");
  isDown = false;
  await root.getByRole('button', {name: 'Try again'}).click();
  await expect(async () => {
    answer();
    await expect(row('Sparkasse')).toBeVisible({timeout: 500});
  }).toPass();
  expect(await places()).toEqual(waiting);
});

test('every tested bank has a guide with its own title and all its steps, and no other bank has one', async ({
  page,
  request,
}, {project}) => {
  const showsSync = await readsSyncList(request);
  const published = (await (await request.get('/guides/banks.json')).json()) as FinderBank[];
  const withSync = new Set(published.flatMap(({guide, listed}) => (guide && listed ? guide : [])));
  const titles = new Set<string>();
  for (const bank of TESTED) {
    const response = await request.get(`/guides/${bank.id}`);
    expect(response.status(), bank.id).toBe(200);
    const {title, text} = await page.evaluate(
      (html) => {
        const guide = new DOMParser().parseFromString(html, 'text/html');
        return {
          title: guide.title,
          text: guide.querySelector('main')!.textContent,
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
    const hasSync = !showsSync || withSync.has(bank.id);
    expect(text.includes('With bank sync'), bank.id).toBe(hasSync);
    expect(text.includes('€5.99 a month'), bank.id).toBe(hasSync);
    expect(text.includes('a month. Not every bank supports it.'), bank.id).toBe(!showsSync);
    if (hasSync)
      expect(text, bank.id).toContain(project.name === 'open' ? 'Get Plus' : 'Coming soon');
    titles.add(title);
  }
  expect(titles.size).toBe(TESTED.length);
  expect((await request.get('/guides/ing-at')).status(), 'a closed bank').toBe(404);

  const guides = new Set(published.flatMap(({guide}) => guide ?? []));
  expect([...guides].toSorted()).toEqual(TESTED.map(({id}) => id).toSorted());
  expect(published.filter(({country}) => country === 'GB')).toEqual([]);
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const listed = [...sitemap.matchAll(/\/guides\/([\w-]{3,})</g)].map(([, id]) => id!);
  expect(listed.filter((id) => !['any', 'bank-sync'].includes(id)).toSorted()).toEqual(
    [...guides].toSorted(),
  );
});

test('a bank without a guide gets the steps for any bank, with bank sync when it has it', async ({
  page,
  request,
}) => {
  const showsSync = await readsSyncList(request);
  await countVisits(page);
  for (const [path, hasSync] of [
    ['/guides/any', !showsSync],
    ['/guides/bank-sync', true],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', {name: 'With a statement file'})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'With bank sync'})).toBeVisible({
      visible: hasSync,
    });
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
  await finder(page).row('bunq').click();
  await expect(signUp).toHaveAttribute('href', `${APP}/signup?ref=example-newsletter`);
});
