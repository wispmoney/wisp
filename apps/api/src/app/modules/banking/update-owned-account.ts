import type {EntityManager} from 'typeorm';
import type {QueryDeepPartialEntity} from 'typeorm/query-builder/QueryPartialEntity';

import type {Account} from '@modules/account/account.entity';

import {BankAccount} from './bank-account.entity';
import {ownedBankAccountSql} from './owned-rows-sql';

export async function updateOwnedAccount(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	values: QueryDeepPartialEntity<BankAccount>,
): Promise<void> {
	await manager
		.createQueryBuilder()
		.update(BankAccount)
		.set(values)
		.where('"id" = :id', {id: bankAccountId})
		.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
		.execute();
}
