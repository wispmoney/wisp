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
    await tagRow(page, 30).scrollIntoViewIfNeeded();
    await expect(tagRow(page, 30)).toBeInViewport({ratio: 1});
    await expect(newTag(page)).not.toBeInViewport();
  });
}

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
  const release = async () => {
    hold = false;
    for (const go of held.splice(0)) go();
    await expect(loading).toHaveCount(0);
    hold = true;
  };
  const open = async () => {
    await page.goto('/settings/tags');
    await expect(loading).toBeVisible();
    await animationsSettled(settingsDialog(page));
    return (await boxOf(loading)).height;
  };

  const firstVisit = await open();
  await release();
  await expect(tagRow(page, 3)).toBeVisible();
  const rows = (await boxOf(tagRow(page, 3))).height * 3;
  expect(firstVisit).toBeLessThan(rows / 2);

  expect(Math.abs((await open()) - rows)).toBeLessThanOrEqual(3);
  count = 0;
  await release();
  await expect(tagRow(page, 1)).toHaveCount(0);

  expect(await open()).toBe(firstVisit);
  count = 3;
  await release();
  await expect(tagRow(page, 3)).toBeVisible();

  await page.route(`${API_URL}/auth/logout`, (route) =>
    fulfillJson(route, {message: 'Logged out.'}),
  );
  if (!(await page.getByTestId('log-out-button').isVisible())) await page.goto('/settings');
  await page.getByTestId('log-out-button').click();
  await expect(page).toHaveURL(/\/login/);
  expect(await open()).toBe(firstVisit);
  await release();
});
