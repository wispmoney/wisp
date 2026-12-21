import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankConnection} from '../bank-connection.entity';
import {connectionNotFound} from '../errors/banking-errors';

export async function findOwnedConnection(
	repository: Repository<BankConnection>,
	accountId: Account['id'],
	connectionId: BankConnection['id'],
): Promise<BankConnection> {
	const connection = await repository.findOne({where: {id: connectionId, account: {id: accountId}}});
	if (!connection) throw connectionNotFound();
	return connection;
}
