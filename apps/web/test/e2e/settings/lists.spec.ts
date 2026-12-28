import type {Page} from '@playwright/test';
import type {PersonalAccessToken, PersonalAccessTokenCreateRequest} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, logIn, settingsDialog, test} from '../../fixtures';
import {holdRequests, mockApi} from '../../utils/api-mocks';
import {animationsSettled, boxOf} from '../../utils/layout';

const TOKENS = `${API_URL}/personal-access-tokens`;

const manyTokens = (page: Page) =>
  mockApi<PersonalAccessToken[]>(
    page,
    TOKENS,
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

const tokens = (page: Page) =>
  settingsDialog(page)
    .root.getByRole('region', {name: 'Access tokens', exact: true})
    .getByRole('listitem');

test('a section opens at its top after another was scrolled', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 1440, height: 500});
  await manyTokens(page);
  await page.goto('/settings/integrations');
  await expect(tokens(page)).toHaveCount(30);
  await tokens(page).first().hover();
  await page.mouse.wheel(0, 5000);
  await expect(tokens(page).last()).toBeInViewport({ratio: 1});

  const {section, title} = settingsDialog(page);
  await section('Security').click();
  await expect(title('Security')).toBeInViewport({ratio: 1});
  await title('Security').hover();
  await page.mouse.wheel(0, 5000);
  await expect(title('Security')).not.toBeInViewport();
  await section('Integrations').click();
  await expect(tokens(page).first()).toBeInViewport({ratio: 1});
});

test('a loading list holds one line where it never loaded, then the rows it last had, until it is empty or logged out', async ({
  page,
  freshAccount,
}) => {
  const addToken = async () => {
    const created = await page.request.post(TOKENS, {
      data: {
        name: 'Example token',
        password: freshAccount.password,
      } satisfies PersonalAccessTokenCreateRequest,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(created.status()).toBe(201);
  };
  for (let index = 0; index < 3; index++) await addToken();
  let release = await holdRequests(page, TOKENS);
  const loading = settingsDialog(page).root.getByRole('status').filter({hasText: 'Loading'});
  const loadThenHoldNext = async () => {
    release();
    await expect(loading).toHaveCount(0);
    release = await holdRequests(page, TOKENS);
  };
  const open = async () => {
    await page.goto('/settings/integrations');
    await expect(loading).toBeVisible();
    await animationsSettled(settingsDialog(page).root);
    return (await boxOf(loading)).height;
  };

  try {
    const firstVisit = await open();
    await loadThenHoldNext();
    await expect(tokens(page)).toHaveCount(3);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .not.toBeNull();
    await page.clock.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    const rows = (await boxOf(tokens(page).first())).height * 3;
    expect(firstVisit).toBeLessThan(rows / 2);

    expect(Math.abs((await open()) - rows)).toBeLessThanOrEqual(3);
    await loadThenHoldNext();
    await settingsDialog(page).logOut();
    await expect(page).toHaveURL(/\/login/);
    await logIn(page.request, freshAccount);
    expect(await open()).toBe(firstVisit);
    await loadThenHoldNext();
  } finally {
    release();
  }
});
