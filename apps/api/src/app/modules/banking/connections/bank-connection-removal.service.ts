import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankConnectionRemoveRequest} from '@wisp/contracts';
import {DataSource, EntityManager, In, Repository} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {dateInTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {namedBank} from '../bank-identity';
import {
	BANK_CONNECTION_PROVIDERS,
	BANK_CONNECTION_STATUSES,
	DESTRUCTIVE_CONNECTION_STATUSES,
	UNFINISHED_AUTHORIZATION_STATUSES,
} from '../banking-sync.constants';
import {countsOnlyBookedPayments} from '../banking.utils';
import {DerivedDataRefreshService} from '../derived-data-refresh.service';
import {connectionError, connectionNotFound} from '../errors/banking.error';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankingConnectionLockService} from '../sync/banking-connection-lock.service';
import {LastAccountSyncService} from '../sync/last-account-sync.service';
import {readRemovedBankPeriods} from '../sync/removed-bank-periods';
import {ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {releaseLockSafely, safeErrorCode} from './bank-connection.utils';
import {BankingAuthorizationStateService} from './banking-authorization-state.service';
import {BankingConsentRevocationService} from './banking-consent-revocation.service';
import {FileAccountBalanceService} from './file-account-balance.service';
import {fileAccountProviderId, lockExistingFileConnection, lockFileConnection} from './file-connection';
import {findOwnedConnection} from './find-owned-connection';
import {PendingProviderDeleteService} from './pending-provider-delete.service';

const REMOVABLE_CONNECTION_STATUSES = [
	...UNFINISHED_AUTHORIZATION_STATUSES,
	...DESTRUCTIVE_CONNECTION_STATUSES,
] as const;

function keepsAccounts(connection: BankConnection, {keepAccounts}: BankConnectionRemoveRequest): boolean {
	return keepAccounts === true && connection.provider !== BANK_CONNECTION_PROVIDERS.FILE;
}

@Injectable()
export class BankConnectionRemovalService {
	private readonly logger = new Logger(BankConnectionRemovalService.name);

	constructor(
		@InjectRepository(BankConnection)
		private readonly bankConnectionRepository: Repository<BankConnection>,
		@InjectRepository(BankAccount)
		private readonly bankAccountRepository: Repository<BankAccount>,
		private readonly dataSource: DataSource,
		private readonly authorizationStateService: BankingAuthorizationStateService,
		private readonly connectionLockService: BankingConnectionLockService,
		private readonly consentRevocationService: BankingConsentRevocationService,
		private readonly pendingProviderDeletes: PendingProviderDeleteService,
		private readonly fileAccountBalanceService: FileAccountBalanceService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
		private readonly lastAccountSync: LastAccountSyncService,
	) {}

	async removeConnection(
		accountId: Account['id'],
		connectionId: BankConnection['id'],
		removal: BankConnectionRemoveRequest = {},
	): Promise<void> {
		await findOwnedConnection(this.bankConnectionRepository, accountId, connectionId);

		const connectionLock = await this.connectionLockService.acquire(connectionId);
		let invalidatedConnectionIds: Array<BankConnection['id']> = [];

		try {
			connectionLock.assertHealthy();
			const connectionToRevoke = await findOwnedConnection(
				this.bankConnectionRepository,
				accountId,
				connectionId,
			);
			await this.assertRemovable(connectionToRevoke, removal, this.bankAccountRepository);
			const unconfirmed = await this.consentRevocationService.revokeSessions([connectionToRevoke]);
			connectionLock.assertHealthy();

			invalidatedConnectionIds = await transactionWithDeadlockRetry(this.dataSource, async (manager) => {
				connectionLock.assertHealthy();
				const connectionRepository = manager.getRepository(BankConnection);
				const bankAccountRepository = manager.getRepository(BankAccount);
				const candidateConnection = await findOwnedConnection(connectionRepository, accountId, connectionId);

				await rawQuery(manager, 'SELECT "id" FROM "accounts" WHERE "id" = $1 FOR UPDATE', [accountId]);
				const movesAccounts =
					keepsAccounts(candidateConnection, removal) &&
					(await bankAccountRepository.count({
						where: {bankConnection: {id: candidateConnection.id, accountId}},
					})) > 0;
				const fileConnection = movesAccounts
					? await lockFileConnection(manager, accountId)
					: await lockExistingFileConnection(manager, accountId);
				const pendingConnections = await connectionRepository.find({
					where: {
						account: {id: accountId},
						provider: candidateConnection.provider,
						aspspName: candidateConnection.aspspName,
						aspspCountry: candidateConnection.aspspCountry,
						status: BANK_CONNECTION_STATUSES.PENDING_AUTHORIZATION,
					},
					order: {id: 'ASC'},
					lock: {mode: 'pessimistic_write'},
				});
				const connection = await connectionRepository.findOne({
					where: {id: connectionId, account: {id: accountId}},
					lock: {mode: 'pessimistic_write'},
				});

				if (!connection) throw connectionNotFound();
				const isDestructive = await this.assertRemovable(connection, removal, bankAccountRepository);

				const cancelledConnectionIds = isDestructive ? pendingConnections.map(({id}) => id) : [];
				if (cancelledConnectionIds.length > 0) {
					await connectionRepository.update(
						{id: In(cancelledConnectionIds), status: BANK_CONNECTION_STATUSES.PENDING_AUTHORIZATION},
						{status: BANK_CONNECTION_STATUSES.CANCELLED, authorizationStateHash: null},
					);
				}

				const anchored = await this.fileAccountBalanceService.findAnchoredByConnection(
					manager,
					accountId,
					connection.id,
				);
				const kept =
					isDestructive && keepsAccounts(connection, removal)
						? await this.moveAccountsToFileConnection(manager, accountId, connection, fileConnection)
						: [];
				const stillNamed = unconfirmed.filter((reference) => reference === connection.providerSessionId);
				await connectionRepository.remove(connection);
				await this.pendingProviderDeletes.record(
					manager,
					BANK_CONNECTION_PROVIDERS.ENABLE_BANKING,
					'session',
					stillNamed,
				);
				await this.fileAccountBalanceService.recomputeAll(manager, accountId, [
					...new Set([...anchored, ...kept]),
				]);
				connectionLock.assertHealthy();
				return [connectionId, ...cancelledConnectionIds];
			});
		} finally {
			if (invalidatedConnectionIds.length > 0) {
				try {
					await this.authorizationStateService.removeForConnections(invalidatedConnectionIds);
				} catch (error) {
					this.logger.warn(`Banking authorization cleanup failed: ${safeErrorCode(error)}`);
				}
			}

			await releaseLockSafely(connectionLock, this.logger, 'Banking synchronization lock release failed');
		}

		await this.derivedDataRefresh.refresh(accountId, {kind: 'removal'});
	}

	private async moveAccountsToFileConnection(
		manager: EntityManager,
		ownerId: Account['id'],
		connection: BankConnection,
		fileConnection: BankConnection | null,
	): Promise<BankAccount['id'][]> {
		const bankAccountRepository = manager.getRepository(BankAccount);
		const accounts = await bankAccountRepository.find({
			where: {bankConnection: {id: connection.id}},
			order: {id: 'ASC'},
		});
		if (accounts.length === 0) return [];
		if (!fileConnection) throw connectionNotFound();
		const owner = await manager.getRepository(Account).findOneOrFail({
			select: {id: true, timeZone: true},
			where: {id: ownerId},
		});
		const fileAccounts = await bankAccountRepository.find({
			select: {id: true, providerAccountId: true},
			where: {bankConnection: {id: fileConnection.id}},
		});
		const takenIds = new Set(fileAccounts.map(({providerAccountId}) => providerAccountId));
		for (const account of accounts) {
			const iban = account.iban?.replace(/\s+/g, '').toUpperCase();
			const fileId = iban ? fileAccountProviderId(iban, account.currency) : null;
			const providerAccountId = fileId && !takenIds.has(fileId) ? fileId : account.providerAccountId;
			takenIds.add(providerAccountId);
			const {currentBalanceAmount: amount, currentBalanceType, balanceUpdatedAt} = account;
			const shown =
				amount !== null && balanceUpdatedAt !== null
					? {
							amount,
							day: dateInTimeZone(balanceUpdatedAt, owner.timeZone),
							booked: countsOnlyBookedPayments({balanceType: currentBalanceType ?? ''}),
						}
					: null;
			const periods = await this.lastAccountSync.findRemovedBankPeriods(manager, ownerId, {
				...account,
				removedBankPeriods: readRemovedBankPeriods(account.removedBankPeriods),
				current: shown,
				coveredFrom: account.syncCoveredFrom,
				coveredThrough: account.syncCoveredThrough,
			});
			await bankAccountRepository
				.createQueryBuilder()
				.update()
				.set({
					bankConnection: {id: fileConnection.id},
					providerAccountId,
					...namedBank(connection.aspspName),
					removedBankPeriods: periods.length > 0 ? periods : null,
					statedBalanceAmount: shown && shown.amount,
					statedBalanceDate: shown && shown.day,
				})
				.where('"id" = :id', {id: account.id})
				.andWhere('"bankConnectionId" = :connectionId', {connectionId: connection.id})
				.andWhere(ownedBankAccountSql(':ownerId', '"id"'), {ownerId})
				.execute();
		}
		const ids = accounts.map(({id}) => id);
		await this.importedRowRecords.records.moveToConnection(manager, ownerId, connection.id, fileConnection.id);
		return ids;
	}

	private async assertRemovable(
		connection: BankConnection,
		{confirmation, keepAccounts}: BankConnectionRemoveRequest,
		bankAccountRepository: Repository<BankAccount>,
	): Promise<boolean> {
		const isDestructive = DESTRUCTIVE_CONNECTION_STATUSES.includes(
			connection.status as (typeof DESTRUCTIVE_CONNECTION_STATUSES)[number],
		);
		if (
			!REMOVABLE_CONNECTION_STATUSES.includes(connection.status as (typeof REMOVABLE_CONNECTION_STATUSES)[number])
		) {
			throw connectionError(409, 'connection_not_removable');
		}
		if (isDestructive && !keepsAccounts(connection, {keepAccounts}) && confirmation !== 'DELETE') {
			throw connectionError(400, 'removal_unconfirmed');
		}
		if (!isDestructive && (await bankAccountRepository.count({where: {bankConnection: {id: connection.id}}})) > 0) {
			throw connectionError(409, 'connection_not_removable');
		}
		return isDestructive;
	}
}
