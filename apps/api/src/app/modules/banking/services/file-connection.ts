import {EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankConnection} from '../bank-connection.entity';
import {
	BANK_CONNECTION_PROVIDERS,
	BANK_CONNECTION_STATUSES,
	BANK_SYNC_STATUSES,
	FILE_CONNECTION_ASPSP,
} from './banking-sync.constants';

export async function lockFileConnection(
	manager: EntityManager,
	ownerId: Account['id'],
): Promise<BankConnection | null> {
	if (!(await lockOwnerForFileConnection(manager, ownerId))) return null;
	const connections = manager.getRepository(BankConnection);
	await connections
		.createQueryBuilder()
		.insert()
		.into(BankConnection)
		.values({
			account: {id: ownerId},
			provider: BANK_CONNECTION_PROVIDERS.FILE,
			aspspName: FILE_CONNECTION_ASPSP.name,
			aspspCountry: FILE_CONNECTION_ASPSP.country,
			status: BANK_CONNECTION_STATUSES.AUTHORIZED,
			syncStatus: BANK_SYNC_STATUSES.IDLE,
			nextSyncAt: null,
			consentValidUntil: null,
			providerSessionId: null,
		})
		.orIgnore()
		.updateEntity(false)
		.execute();
	return findLockedFileConnection(manager, ownerId);
}

export async function lockExistingFileConnection(
	manager: EntityManager,
	ownerId: Account['id'],
): Promise<BankConnection | null> {
	if (!(await lockOwnerForFileConnection(manager, ownerId))) return null;
	return findLockedFileConnection(manager, ownerId);
}

// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": lock the owner account row, then the imported-files connection.
async function lockOwnerForFileConnection(manager: EntityManager, ownerId: Account['id']): Promise<boolean> {
	const owners: unknown[] = await manager.query('SELECT "id" FROM "accounts" WHERE "id" = $1 FOR KEY SHARE', [
		ownerId,
	]);
	return owners.length > 0;
}

function findLockedFileConnection(manager: EntityManager, ownerId: Account['id']): Promise<BankConnection | null> {
	return manager.getRepository(BankConnection).findOne({
		where: {accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
		lock: {mode: 'pessimistic_write'},
	});
}

export function fileAccountProviderId(identifier: string, currency: string): string {
	return `file:${identifier}:${currency}`;
}
