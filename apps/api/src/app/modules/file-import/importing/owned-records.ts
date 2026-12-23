import {EntityManager, In} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';

import {importRequestError} from '../bank-import-request.error';
import {BankImport} from './bank-import.entity';

export async function findOwnedImport(
	manager: EntityManager,
	ownerId: Account['id'],
	importId: BankImport['id'],
): Promise<BankImport> {
	const record = await manager.getRepository(BankImport).findOne({where: {id: importId, accountId: ownerId}});
	if (!record) throw importRequestError(404, 'import_not_found');
	return record;
}

export async function findOwnedAccounts(
	manager: EntityManager,
	ownerId: Account['id'],
	ids: readonly BankAccount['id'][],
): Promise<Map<BankAccount['id'], BankAccount>> {
	if (ids.length === 0) return new Map();
	const accounts = await manager.getRepository(BankAccount).find({
		where: {id: In([...new Set(ids)]), bankConnection: {accountId: ownerId}},
		relations: {bankConnection: true},
	});
	return new Map(accounts.map((account) => [account.id, account]));
}

export function isFileAccount({bankConnection}: BankAccount): boolean {
	return bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE;
}
