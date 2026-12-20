import {ConflictException, Injectable, NotFoundException} from '@nestjs/common';
import type {UpdateBankAccountRequest} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {Account} from '@modules/account/account.entity';

import {
	BANKING_ACCOUNT_BANK_FROM_CONNECTION,
	BANKING_ACCOUNT_NOT_FOUND,
	BANKING_ACCOUNT_REMOVED_WITH_CONNECTION,
} from '../api/constants/banking-messages.constants';
import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {namedBank} from '../bank-identity';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {BANK_CONNECTION_PROVIDERS} from './banking-sync.constants';
import {DerivedDataRefreshService} from './derived-data-refresh.service';
import {findOwnedFileAccount} from './file-account-balance.service';
import {ImportedRowRecordsRegistry} from './imported-row-records';

@Injectable()
export class BankAccountSettingsService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly historyWriter: AccountHistoryWriterService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
	) {}

	async update(
		ownerId: Account['id'],
		connectionId: BankConnection['id'],
		bankAccountId: BankAccount['id'],
		{alias, isHidden, bankName}: UpdateBankAccountRequest,
	): Promise<void> {
		const values: AccountSettings = {};
		if (alias !== undefined) values.alias = alias?.trim() || null;
		if (isHidden !== undefined) values.isHidden = isHidden;
		if (bankName === undefined) {
			await updateOwned(this.dataSource.manager, ownerId, connectionId, bankAccountId, values);
			return;
		}

		await findOwnedFileAccount(
			this.dataSource.manager,
			ownerId,
			connectionId,
			bankAccountId,
			() => new ConflictException(BANKING_ACCOUNT_BANK_FROM_CONNECTION),
		);
		Object.assign(values, namedBank(bankName));
		await this.historyWriter.write(ownerId, {fileConnection: 'existing'}, async ({manager, fileConnection}) => {
			if (fileConnection?.id !== connectionId) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
			await updateOwned(manager, ownerId, connectionId, bankAccountId, values);
		});
		await this.derivedDataRefresh.refresh(ownerId, {kind: 'authorization'});
	}

	async removeFileAccount(
		ownerId: Account['id'],
		connectionId: BankConnection['id'],
		bankAccountId: BankAccount['id'],
	): Promise<void> {
		await findOwnedFileAccount(
			this.dataSource.manager,
			ownerId,
			connectionId,
			bankAccountId,
			() => new ConflictException(BANKING_ACCOUNT_REMOVED_WITH_CONNECTION),
		);

		await this.historyWriter.write(ownerId, {fileConnection: 'existing'}, async ({manager, fileConnection}) => {
			const locked =
				fileConnection?.id === connectionId
					? await rawQuery<{id: string}>(
							manager,
							`SELECT "id" FROM "bank_accounts"
							WHERE "id" = $1 AND "bankConnectionId" = $2 AND ${ownedBankAccountSql('$3', '"id"')}
							FOR UPDATE`,
							[bankAccountId, fileConnection.id, ownerId],
						)
					: {rows: []};
			if (locked.rows.length === 0) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
			await this.importedRowRecords.records.forgetAccount(manager, ownerId, bankAccountId);
			await manager
				.createQueryBuilder()
				.delete()
				.from(BankAccount)
				.where('"id" = :id', {id: bankAccountId})
				.andWhere(
					`"bankConnectionId" IN (SELECT file_connection."id" FROM "bank_connections" file_connection
					WHERE file_connection."id" = :connectionId AND file_connection."provider" = :fileProvider)`,
					{connectionId: fileConnection!.id, fileProvider: BANK_CONNECTION_PROVIDERS.FILE},
				)
				.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
				.execute();
		});

		await this.derivedDataRefresh.refresh(ownerId, {kind: 'removal'});
	}
}

type AccountSettings = Partial<Pick<BankAccount, 'alias' | 'isHidden' | 'bankIdentity' | 'bankName'>>;

async function updateOwned(
	manager: EntityManager,
	ownerId: Account['id'],
	connectionId: BankConnection['id'],
	bankAccountId: BankAccount['id'],
	values: AccountSettings,
): Promise<void> {
	const {affected} = await manager
		.createQueryBuilder()
		.update(BankAccount)
		.set(values)
		.where('"id" = :id', {id: bankAccountId})
		.andWhere('"bankConnectionId" = :connectionId', {connectionId})
		.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
		.execute();
	if (!affected) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
}
