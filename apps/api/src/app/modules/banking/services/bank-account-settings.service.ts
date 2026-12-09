import {ConflictException, Injectable, NotFoundException} from '@nestjs/common';
import type {UpdateBankAccountRequest} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {
	BANKING_ACCOUNT_BANK_FROM_CONNECTION,
	BANKING_ACCOUNT_NOT_FOUND,
	BANKING_ACCOUNT_REMOVED_WITH_CONNECTION,
} from '../api/constants/banking-messages.constants';
import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {namedBank} from '../bank-identity';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {BANK_CONNECTION_PROVIDERS} from './banking-sync.constants';
import {DerivedDataRefreshService} from './derived-data-refresh.service';
import {ImportedRowRecordsRegistry} from './imported-row-records';

@Injectable()
export class BankAccountSettingsService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly historyWriter: AccountHistoryWriterService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
	) {}

	/**
	 * A null or blank name goes back to the bank's name; a field left out stays. A bank given for an imported-files
	 * account becomes its bank identity, which import checks, exchange and own-transfer pairing read, so derived data
	 * is decided again after. A synced account is refused one (409): its bank is its connection's.
	 */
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

		// Checked before any lock, so a synced account is refused at once.
		const owned = await this.dataSource.getRepository(BankAccount).findOne({
			where: {id: bankAccountId, bankConnection: {id: connectionId, accountId: ownerId}},
			relations: {bankConnection: true},
		});
		if (!owned) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
		if (owned.bankConnection.provider !== BANK_CONNECTION_PROVIDERS.FILE) {
			throw new ConflictException(BANKING_ACCOUNT_BANK_FROM_CONNECTION);
		}
		Object.assign(values, namedBank(bankName));
		// Under the imported-files connection's lock, as imports read the account's bank under it.
		await this.historyWriter.write(ownerId, {fileConnection: 'existing'}, async ({manager, fileConnection}) => {
			// An authorization may have taken the account back to its bank since.
			if (fileConnection?.id !== connectionId) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
			await updateOwned(manager, ownerId, connectionId, bankAccountId, values);
		});
		await this.derivedDataRefresh.refresh(ownerId, {kind: 'authorization'});
	}

	/**
	 * Own-transfer and exchange pointers to its rows are cleared by their foreign keys and decided again by the refresh
	 * after. A synced account is refused (409): it goes with its connection's removal.
	 */
	async removeFileAccount(
		ownerId: Account['id'],
		connectionId: BankConnection['id'],
		bankAccountId: BankAccount['id'],
	): Promise<void> {
		// Checked before any lock, so a synced account is refused at once.
		const owned = await this.dataSource.getRepository(BankAccount).findOne({
			where: {id: bankAccountId, bankConnection: {id: connectionId, accountId: ownerId}},
			relations: {bankConnection: true},
		});
		if (!owned) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
		if (owned.bankConnection.provider !== BANK_CONNECTION_PROVIDERS.FILE) {
			throw new ConflictException(BANKING_ACCOUNT_REMOVED_WITH_CONNECTION);
		}

		await this.historyWriter.write(ownerId, {fileConnection: 'existing'}, async ({manager, fileConnection}) => {
			// Read again under the imported-files connection's lock: an import or connection removal may have taken it
			// since, or an authorization taken it back to its bank.
			const locked: Array<{id: string}> =
				fileConnection?.id === connectionId
					? await manager.query(
							`SELECT bank_account."id" FROM "bank_accounts" bank_account
							JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
							WHERE bank_account."id" = $1 AND connection."id" = $2 AND connection."accountId" = $3
							FOR UPDATE OF bank_account`,
							[bankAccountId, fileConnection.id, ownerId],
						)
					: [];
			if (locked.length === 0) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
			await this.importedRowRecords.records.forgetAccount(manager, ownerId, bankAccountId);
			await manager.query(
				`DELETE FROM "bank_accounts" bank_account
				USING "bank_connections" connection
				WHERE bank_account."id" = $1 AND connection."id" = bank_account."bankConnectionId"
					AND connection."id" = $2 AND connection."accountId" = $3 AND connection."provider" = $4`,
				[bankAccountId, fileConnection!.id, ownerId, BANK_CONNECTION_PROVIDERS.FILE],
			);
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
	const entries = Object.entries(values);
	const owned: Array<{id: string}> = await manager
		.query(
			`UPDATE "bank_accounts" bank_account
			SET ${entries.map(([column], index) => `"${column}" = $${index + 4}, `).join('')}"updatedAt" = CURRENT_TIMESTAMP
			FROM "bank_connections" connection
			WHERE bank_account."id" = $1 AND connection."id" = bank_account."bankConnectionId"
				AND connection."id" = $2 AND connection."accountId" = $3
			RETURNING bank_account."id"`,
			[bankAccountId, connectionId, ownerId, ...entries.map(([, value]) => value)],
		)
		.then(([rows]: [Array<{id: string}>, number]) => rows);
	if (owned.length === 0) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
}
