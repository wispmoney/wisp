import {EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {UNFINISHED_AUTHORIZATION_STATUSES} from '../banking-sync.constants';
import {ownedBankAccountSql} from '../owned-rows-sql';

export function findListedBankAccounts(manager: EntityManager, accountId: Account['id']): Promise<BankAccount[]> {
	return manager
		.getRepository(BankAccount)
		.createQueryBuilder('bankAccount')
		.innerJoinAndSelect('bankAccount.bankConnection', 'bankConnection')
		.where('bankConnection.status NOT IN (:...unfinished)', {unfinished: UNFINISHED_AUTHORIZATION_STATUSES})
		.andWhere(ownedBankAccountSql(':accountId', '"bankAccount"."id"'), {accountId})
		.orderBy('bankAccount.createdAt', 'ASC')
		.getMany();
}
