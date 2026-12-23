import {randomUUID} from 'node:crypto';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';

import {getApp} from '../setup/e2e.setup';

export function storedBankAccount(id: BankAccount['id']) {
	return getApp()
		.get(DataSource)
		.getRepository(BankAccount)
		.findOneOrFail({where: {id}, relations: {bankConnection: true}});
}

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route records an import only for the statement-file accounts it creates, so the import a writer call names is saved here.
export function saveImportRecord(
	ownerId: Account['id'],
	connectionId: BankConnection['id'],
	bankAccountId: BankAccount['id'],
): Promise<BankImport> {
	return getApp()
		.get(DataSource)
		.getRepository(BankImport)
		.save({
			accountId: ownerId,
			bankConnectionId: connectionId,
			fileHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
			format: 'camt053',
			filesCount: 1,
			rowsParsed: 1,
			rowsAdded: 1,
			rowsAlreadyPresent: 0,
			bankAccountIds: [bankAccountId],
			createdBankAccountIds: [],
		});
}
