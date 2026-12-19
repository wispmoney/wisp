import type {Page} from '@playwright/test';
import type {
  Account,
  OperatorAiSpend,
  OperatorBanks,
  OperatorChanges,
  OperatorControlSettings,
  OperatorWebVitals,
} from '@wisp/contracts';

import {
  createOperatorAiSpend,
  createOperatorBanks,
  createOperatorSettings,
  createOperatorWebVitals,
} from '../data/operator.data';
import {fulfillJson, mockApi} from './api-mocks';

// apps/web/docs/e2e-helpers.md, "Writing a spec": only the database marks an operator, and operator pages read figures shared by every account.
export async function signInAsOperator(page: Page) {
  await page.route('**/accounts/me', async (route) => {
    if (route.request().method() !== 'GET' || route.request().resourceType() === 'document')
      return route.fallback();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({response});
    const account = (await response.json()) as Account;
    return fulfillJson(route, {...account, isOperator: true, twoFactorEnabled: true});
  });
  await mockApi<OperatorAiSpend>(page, '**/operator/ai-spend', createOperatorAiSpend());
  await mockApi<OperatorBanks>(page, '**/operator/banks', createOperatorBanks());
  await mockApi<OperatorWebVitals>(page, '**/operator/web-vitals', createOperatorWebVitals());
  await mockApi<OperatorControlSettings>(page, '**/operator/settings', createOperatorSettings());
  await mockApi<OperatorChanges>(page, '**/operator/changes', {changes: []});
}
