import type {APIRequestContext, Page} from '@playwright/test';
import type {
  Account,
  OperatorAiSpend,
  OperatorBanks,
  OperatorChanges,
  OperatorControlSettings,
  OperatorControlSettingsUpdate,
  OperatorWebVitals,
} from '@wisp/contracts';

import {
  createOperatorAiSpend,
  createOperatorBanks,
  createOperatorSettings,
  createOperatorWebVitals,
} from '../data/operator.data';
import {API_URL, APP_ORIGIN_HEADERS, type TestAccount, expect} from '../fixtures';
import {fulfillJson, mockApi} from './api-mocks';
import {turnOnThroughApi} from './two-factor';

export async function signInAsOperator(page: Page) {
  await page.route('**/accounts/me', async (route) => {
    if (route.request().method() !== 'GET' || route.request().resourceType() === 'document')
      return route.fallback();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({response});
    const account = (await response.json()) as Account;
    return fulfillJson<Account>(route, {...account, isOperator: true, twoFactorEnabled: true});
  });
  await mockApi<OperatorAiSpend>(page, '**/operator/ai-spend', createOperatorAiSpend());
  await mockApi<OperatorBanks>(page, '**/operator/banks', createOperatorBanks());
  await mockApi<OperatorWebVitals>(page, '**/operator/web-vitals', createOperatorWebVitals());
  await mockApi<OperatorControlSettings>(page, '**/operator/settings', createOperatorSettings());
  await mockApi<OperatorChanges>(page, '**/operator/changes', {changes: []});
}

export async function becomeOperator(request: APIRequestContext, account: TestAccount) {
  await turnOnThroughApi(request, account.password);
  const made = await request.post(`${API_URL}/test-data/operator`, {headers: APP_ORIGIN_HEADERS});
  expect(made.status()).toBe(204);
}

export async function setDemo(request: APIRequestContext, settings: OperatorControlSettingsUpdate) {
  const saved = await request.patch(`${API_URL}/operator/settings`, {
    data: settings,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(saved.status()).toBe(200);
}
