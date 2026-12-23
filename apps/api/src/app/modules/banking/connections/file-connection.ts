import {createHash} from 'node:crypto';
import {EntityManager, FindOperator, Like} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {Account} from '@modules/account/account.entity';

import {BankConnection} from '../bank-connection.entity';
import {
	BANK_CONNECTION_PROVIDERS,
	BANK_CONNECTION_STATUSES,
	BANK_SYNC_STATUSES,
	FILE_CONNECTION_ASPSP,
} from '../banking-sync.constants';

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

async function lockOwnerForFileConnection(manager: EntityManager, ownerId: Account['id']): Promise<boolean> {
	const {rows} = await rawQuery(manager, 'SELECT "id" FROM "accounts" WHERE "id" = $1 FOR KEY SHARE', [ownerId]);
	return rows.length > 0;
}

export function findLockedFileConnection(
	manager: EntityManager,
	ownerId: Account['id'],
): Promise<BankConnection | null> {
	return manager.getRepository(BankConnection).findOne({
		where: {accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
		lock: {mode: 'pessimistic_write'},
	});
}

const FILE_ACCOUNT_PREFIX = 'file:';

export function fileAccountProviderId(identifier: string, currency: string): string {
	return `${FILE_ACCOUNT_PREFIX}${identifier}:${currency}`;
}

export function fileIdentificationHash(seed: string): string {
	return `${FILE_ACCOUNT_PREFIX}${createHash('sha256').update(seed).digest('hex')}`;
}

export function isFileIdentificationHash(identificationHash: string): boolean {
	return identificationHash.startsWith(FILE_ACCOUNT_PREFIX);
}

export function fileIdentificationHashes(): FindOperator<string> {
	return Like(`${FILE_ACCOUNT_PREFIX}%`);
}
