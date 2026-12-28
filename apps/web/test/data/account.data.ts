import type {Account, AiAllowance} from '@wisp/contracts';

export function createAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Example Owner',
    email: 'user@example.com',
    isEmailVerified: true,
    baseCurrency: null,
    timeZone: 'Europe/Amsterdam',
    bankSyncEnabled: true,
    twoFactorEnabled: false,
    passwordChangedAt: null,
    isOperator: false,
    aiCategorizationEnabled: true,
    importReminderStep: true,
    monthStartDay: 1,
    setupDoneAt: '2026-01-01T00:00:00.000Z',
    statementBankId: null,
    addDataReminderAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export const AI_ALLOWANCE: AiAllowance = {left: 18_640, max: 20_000, dailyRefill: 100};
