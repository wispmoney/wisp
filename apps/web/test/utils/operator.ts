import type {Page} from '@playwright/test';
import type {OperatorChanges} from '@wisp/contracts';

import {createAccount} from '../data/account.data';
import {
  createOperatorAiSpend,
  createOperatorBanks,
  createOperatorSettings,
  createOperatorWebVitals,
} from '../data/operator.data';
import {mockApi} from './api-mocks';

export async function signInAsOperator(page: Page) {
  await mockApi(page, '**/health', {status: 'ok'});
  await mockApi(page, '**/accounts/me', createAccount({isOperator: true, twoFactorEnabled: true}));
  await mockApi(page, '**/operator/ai-spend', createOperatorAiSpend());
  await mockApi(page, '**/operator/banks', createOperatorBanks());
  await mockApi(page, '**/operator/web-vitals', createOperatorWebVitals());
  await mockApi(page, '**/operator/settings', createOperatorSettings());
  await mockApi(page, '**/operator/changes', {changes: []} satisfies OperatorChanges);
}
