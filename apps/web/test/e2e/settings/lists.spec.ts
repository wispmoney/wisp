import type {Page, Route} from '@playwright/test';
import {TAG_COLORS, type TagWithCount} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {API_URL, expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {animationsSettled, boxOf} from '../../utils/layout';
import {settingsDialog} from '../../utils/settings';

test.use({storageState: {cookies: [], origins: []}});

const tags = (count: number) =>
  Array.from({length: count}, (_, index): TagWithCount => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    name: `Example tag ${index + 1}`,
    color: TAG_COLORS[index % TAG_COLORS.length],
    transactionCount: index,
  }));

const newTag = (page: Page) =>
  settingsDialog(page).getByRole('button', {name: 'New tag', exact: true});
const tagRow = (page: Page, index: number) =>
  settingsDialog(page).getByRole('button', {name: new RegExp(`^Example tag ${index} `)});

test.beforeEach(async ({page}) => {
  await mockJson(
    page,
    `${API_URL}/accounts/me`,
    createAccount({name: 'Alex Example', email: 'alex@example.com'}),
  );
});

for (const {width, height} of [
  {width: 1440, height: 900},
  {width: 390, height: 844},
]) {
  test(`at ${width}px a long list scrolls to its end under a heading that stays, and a window too short for that scrolls the whole page`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height});
    await mockJson(page, `${API_URL}/tags`, tags(30));
    await page.goto('/settings/tags');
    await expect(tagRow(page, 1)).toBeVisible();
    await animationsSettled(settingsDialog(page));
    const heading = await boxOf(newTag(page));

    await tagRow(page, 3).hover();
    await page.mouse.wheel(0, 5000);
    await expect(tagRow(page, 30)).toBeInViewport({ratio: 1});
    expect(await boxOf(newTag(page))).toEqual(heading);

    await page.setViewportSize({width, height: 300});
    const body = settingsDialog(page)
      .locator('[data-radix-scroll-area-viewport]')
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
  await mockJson(page, `${API_URL}/tags`, tags(30));
  await mockJson(
    page,
    '**/personal-access-tokens',
    Array.from({length: 30}, (_, index) => ({
      id: `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
      name: `Example token ${index + 1}`,
      prefix: 'wisp_example',
      createdAt: '2026-11-01T12:00:00.000Z',
      lastUsedAt: null,
      expiresAt: null,
    })),
  );
  const settings = settingsDialog(page);
  const section = (name: string) => settings.getByRole('link', {name, exact: true});
  const tokens = settings.getByTestId('access-token-row');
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
}) => {
  let count = 3;
  const held: (() => void)[] = [];
  let hold = true;
  const answer = (route: Route) => fulfillJson(route, tags(count));
  await page.route(`${API_URL}/tags`, async (route) => {
    if (hold) await new Promise<void>((release) => held.push(release));
    await answer(route);
  });
  const loading = settingsDialog(page).getByRole('status').filter({hasText: 'Loading tags'});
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
    await animationsSettled(settingsDialog(page));
    return (await boxOf(loading)).height;
  };

  try {
    const firstVisit = await open();
    await loadThenHoldNext();
    await expect(tagRow(page, 3)).toBeVisible();
    // The sizes outlive the saved data itself, which lasts a day.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .not.toBeNull();
    await page.clock.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    const rows = (await boxOf(tagRow(page, 3))).height * 3;
    expect(firstVisit).toBeLessThan(rows / 2);

    expect(Math.abs((await open()) - rows)).toBeLessThanOrEqual(3);
    count = 0;
    await loadThenHoldNext();
    await expect(tagRow(page, 1)).toHaveCount(0);

    expect(await open()).toBe(firstVisit);
    count = 3;
    await loadThenHoldNext();
    await expect(tagRow(page, 3)).toBeVisible();

    await page.route(`${API_URL}/auth/logout`, (route) =>
      fulfillJson(route, {message: 'Logged out.'}),
    );
    if (!(await page.getByTestId('log-out-button').isVisible())) await page.goto('/settings');
    await page.getByTestId('log-out-button').click();
    await expect(page).toHaveURL(/\/login/);
    expect(await open()).toBe(firstVisit);
    await loadThenHoldNext();
  } finally {
    release();
  }
});
