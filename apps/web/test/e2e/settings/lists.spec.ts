import type {Page} from '@playwright/test';
import {type PersonalAccessToken, TAG_COLORS, type Tag, type TagSaveRequest} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, logIn, settingsDialog, test} from '../../fixtures';
import {mockApi} from '../../utils/api-mocks';
import {animationsSettled, boxOf} from '../../utils/layout';

const tagName = (index: number) => `Example tag ${String(index).padStart(2, '0')}`;

async function createTags(page: Page, count: number) {
  const created = await Promise.all(
    Array.from({length: count}, (_, index) =>
      page.request.post(`${API_URL}/tags`, {
        data: {
          name: tagName(index + 1),
          color: TAG_COLORS[index % TAG_COLORS.length],
        } satisfies TagSaveRequest,
        headers: APP_ORIGIN_HEADERS,
      }),
    ),
  );
  expect(created.map((response) => response.status())).toEqual(Array(count).fill(201));
  return Promise.all(created.map(async (response) => (await response.json()) as Tag));
}

const newTag = (page: Page) =>
  settingsDialog(page).root.getByRole('button', {name: 'New tag', exact: true});
const tagRow = (page: Page, index: number) =>
  settingsDialog(page).root.getByRole('button', {name: new RegExp(`^${tagName(index)} `)});

test.beforeEach(async ({freshAccount: _account}) => {});

for (const {width, height} of [
  {width: 1440, height: 900},
  {width: 390, height: 844},
]) {
  test(`at ${width}px a long list scrolls to its end under a heading that stays, and a window too short for that scrolls the whole page`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height});
    await createTags(page, 30);
    await page.goto('/settings/tags');
    await expect(tagRow(page, 1)).toBeVisible();
    await animationsSettled(settingsDialog(page).root);
    const heading = await boxOf(newTag(page));

    await tagRow(page, 3).hover();
    await page.mouse.wheel(0, 5000);
    await expect(tagRow(page, 30)).toBeInViewport({ratio: 1});
    expect(await boxOf(newTag(page))).toEqual(heading);

    await page.setViewportSize({width, height: 300});
    const body = settingsDialog(page)
      .root.locator('[data-radix-scroll-area-viewport]')
      .filter({has: page.getByRole('button', {name: 'New tag'})});
    await expect(body).not.toHaveCSS('overflow-y', 'hidden');
    await body.hover();
    await page.mouse.wheel(0, -5000);
    await expect(newTag(page)).toBeInViewport({ratio: 1});
    await page.mouse.wheel(0, 5000);
    await expect(tagRow(page, 30)).toBeInViewport({ratio: 1});
    await expect(newTag(page)).not.toBeInViewport();
  });
}

test('a section opens at its top after another was scrolled', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 500});
  await createTags(page, 30);
  await mockApi<PersonalAccessToken[]>(
    page,
    '**/personal-access-tokens',
    Array.from({length: 30}, (_, index) => ({
      id: `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
      name: `Example token ${index + 1}`,
      prefix: 'wisp_example',
      scopes: ['read'],
      createdAt: '2026-11-01T12:00:00.000Z',
      lastUsedAt: null,
      expiresAt: null,
    })),
  );
  const settings = settingsDialog(page).root;
  const section = (name: string) => settings.getByRole('link', {name, exact: true});
  const tokens = settings
    .getByRole('region', {name: 'Access tokens', exact: true})
    .getByRole('listitem');
  await page.goto('/settings/integrations');
  await expect(tokens).toHaveCount(30);
  await section('Tags').click();
  await expect(tagRow(page, 1)).toBeVisible();
  await tagRow(page, 2).hover();
  await page.mouse.wheel(0, 5000);
  await expect(tagRow(page, 30)).toBeInViewport({ratio: 1});

  await section('Integrations').click();
  await expect(tokens.first()).toBeInViewport({ratio: 1});
  await tokens.first().hover();
  await page.mouse.wheel(0, 5000);
  await expect(tokens.first()).not.toBeInViewport();
  await section('Tags').click();
  await expect(tagRow(page, 1)).toBeInViewport({ratio: 1});
});

test('a loading list holds one line where it never loaded, then the rows it last had, until it is empty or logged out', async ({
  page,
  freshAccount,
}) => {
  let created = await createTags(page, 3);
  const held: (() => void)[] = [];
  let hold = true;
  await page.route(`${API_URL}/tags`, async (route) => {
    if (hold) await new Promise<void>((release) => held.push(release));
    await route.fallback();
  });
  const loading = settingsDialog(page).root.getByRole('status').filter({hasText: 'Loading tags'});
  const release = () => {
    hold = false;
    for (const go of held.splice(0)) go();
  };
  const loadThenHoldNext = async () => {
    release();
    await expect(loading).toHaveCount(0);
    hold = true;
  };
  const open = async () => {
    await page.goto('/settings/tags');
    await expect(loading).toBeVisible();
    await animationsSettled(settingsDialog(page).root);
    return (await boxOf(loading)).height;
  };

  try {
    const firstVisit = await open();
    await loadThenHoldNext();
    await expect(tagRow(page, 3)).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .not.toBeNull();
    await page.clock.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    const rows = (await boxOf(tagRow(page, 3))).height * 3;
    expect(firstVisit).toBeLessThan(rows / 2);

    expect(Math.abs((await open()) - rows)).toBeLessThanOrEqual(3);
    const deleted = await Promise.all(
      created.map(({id}) =>
        page.request.delete(`${API_URL}/tags/${id}`, {headers: APP_ORIGIN_HEADERS}),
      ),
    );
    expect(deleted.every((response) => response.ok())).toBe(true);
    await loadThenHoldNext();
    await expect(tagRow(page, 1)).toHaveCount(0);

    expect(await open()).toBe(firstVisit);
    created = await createTags(page, 3);
    await loadThenHoldNext();
    await expect(tagRow(page, 3)).toBeVisible();

    await settingsDialog(page).logOut();
    await expect(page).toHaveURL(/\/login/);
    await logIn(page.request, freshAccount);
    expect(await open()).toBe(firstVisit);
    await loadThenHoldNext();
  } finally {
    release();
  }
});
