import type {Page} from '@playwright/test';
import type {
  Account,
  OperatorAiSpend,
  OperatorBanks,
  OperatorChanges,
  OperatorControlSettings,
  OperatorWebVitals,
} from '@wisp/contracts';

import {createAccount} from '../data/account.data';
import {
  createOperatorAiSpend,
  createOperatorBanks,
  createOperatorSettings,
  createOperatorWebVitals,
} from '../data/operator.data';
import {mockApi} from './api-mocks';

export async function signInAsOperator(page: Page) {
  await mockApi<{status: 'ok'}>(page, '**/health', {status: 'ok'});
  await mockApi<Account>(
    page,
    '**/accounts/me',
    createAccount({isOperator: true, twoFactorEnabled: true}),
  );
  await mockApi<OperatorAiSpend>(page, '**/operator/ai-spend', createOperatorAiSpend());
  await mockApi<OperatorBanks>(page, '**/operator/banks', createOperatorBanks());
  await mockApi<OperatorWebVitals>(page, '**/operator/web-vitals', createOperatorWebVitals());
  await mockApi<OperatorControlSettings>(page, '**/operator/settings', createOperatorSettings());
  await mockApi<OperatorChanges>(page, '**/operator/changes', {changes: []});
}
