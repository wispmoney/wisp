import type {Account as AccountResponse} from '@wisp/contracts';

import {Account} from '../account.entity';

/** The public account fields; never the password hash. */
export function toAccountResponse(account: Account): AccountResponse {
	return {
		id: account.id,
		name: account.name,
		email: account.email,
		isEmailVerified: account.isEmailVerified,
		// A freshly saved signup entity omits the column.
		baseCurrency: account.baseCurrency ?? null,
		timeZone: account.timeZone,
		bankSyncEnabled: account.bankSyncEnabled,
		twoFactorEnabled: Boolean(account.twoFactorSecret),
		passwordChangedAt: account.passwordChangedAt?.toISOString() ?? null,
		isOperator: account.isOperator ?? false,
		aiCategorizationEnabled: account.aiCategorizationEnabled ?? true,
		importReminderStep: account.importReminderStep ?? true,
		monthStartDay: account.monthStartDay ?? 1,
		createdAt: account.createdAt.toISOString(),
		updatedAt: account.updatedAt.toISOString(),
	};
}
