import {EntityManager} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';

import {Account} from './account.entity';

export async function endSetupWithData(manager: EntityManager, accountId: Account['id'], now: Date): Promise<void> {
	await manager
		.createQueryBuilder()
		.update(Account)
		.set({
			...KEEP_UPDATED_AT,
			setupDoneAt: () => 'COALESCE("setupDoneAt", :now)',
			statementBankId: null,
			addDataReminderAt: null,
		})
		.where('"id" = :accountId', {accountId})
		.andWhere('("setupDoneAt" IS NULL OR "statementBankId" IS NOT NULL OR "addDataReminderAt" IS NOT NULL)')
		.setParameter('now', now)
		.execute();
}
