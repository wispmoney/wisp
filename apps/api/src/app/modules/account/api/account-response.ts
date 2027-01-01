import type {Account as AccountResponse} from '@wisp/contracts';

import {Account} from '../account.entity';
import {isDemo} from '../demo-account';

export function toAccountResponse(account: Account): AccountResponse {
	return {
		id: account.id,
		name: '',
		email: account.email,
		isDemo: isDemo(account),
		isEmailVerified: account.isEmailVerified,
		// TypeORM: a freshly saved sign-up entity omits the column.
		baseCurrency: account.baseCurrency ?? null,
		timeZone: account.timeZone,
		bankSyncEnabled: account.bankSyncEnabled,
		twoFactorEnabled: Boolean(account.twoFactorSecret),
		passwordChangedAt: account.passwordChangedAt?.toISOString() ?? null,
		isOperator: account.isOperator ?? false,
		aiCategorizationEnabled: account.aiCategorizationEnabled ?? true,
		importReminderStep: account.importReminderStep ?? true,
		monthStartDay: account.monthStartDay ?? 1,
		setupDoneAt: account.setupDoneAt?.toISOString() ?? null,
		statementBankId: account.statementBankId ?? null,
		addDataReminderAt: account.addDataReminderAt?.toISOString() ?? null,
		createdAt: account.createdAt.toISOString(),
		updatedAt: account.updatedAt.toISOString(),
	};
}
