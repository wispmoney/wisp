import {BadRequestException, ConflictException, Injectable, Logger, NotFoundException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankConnectionRemoveRequest} from '@wisp/contracts';
import {DataSource, EntityManager, In, Repository} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';

import {
	BANKING_CONNECTION_NOT_FOUND,
	BANKING_CONNECTION_NOT_REMOVABLE,
	BANKING_CONNECTION_REMOVAL_CONFIRMATION_REQUIRED,
} from '../api/constants/banking-messages.constants';
import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {namedBank} from '../bank-identity';
import {releaseLockSafely, safeErrorCode} from './bank-connection.utils';
import {BankingAuthorizationStateService} from './banking-authorization-state.service';
import {BankingConnectionLockService} from './banking-connection-lock.service';
import {BankingConsentRevocationService} from './banking-consent-revocation.service';
import {
	BANK_CONNECTION_PROVIDERS,
	BANK_CONNECTION_STATUSES,
	DESTRUCTIVE_CONNECTION_STATUSES,
	UNFINISHED_AUTHORIZATION_STATUSES,
} from './banking-sync.constants';
import {DerivedDataRefreshService} from './derived-data-refresh.service';
import {FileAccountBalanceService} from './file-account-balance.service';
import {fileAccountProviderId, lockExistingFileConnection, lockFileConnection} from './file-connection';
import {findOwnedConnection} from './find-owned-connection';
import {ImportedRowRecordsRegistry} from './imported-row-records';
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
	) {}

	async removeConnection(
		accountId: Account['id'],
		connectionId: BankConnection['id'],
		removal: BankConnectionRemoveRequest = {},
	): Promise<void> {
		await findOwnedConnection(this.bankConnectionRepository, accountId, connectionId);

		const connectionLock = await this.connectionLockService.acquire(connectionId);
		let deletionCommitted = false;
		let authorizationConnectionIdsToClean = [connectionId];

		try {
			connectionLock.assertHealthy();
			// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": removal closes the bank consent under the lease, after the refusals, before deleting the row.
			const connectionToRevoke = await findOwnedConnection(
				this.bankConnectionRepository,
				accountId,
				connectionId,
			);
			await this.assertRemovable(connectionToRevoke, removal, this.bankAccountRepository);
			const unconfirmed = await this.consentRevocationService.revokeSessions([connectionToRevoke]);
			connectionLock.assertHealthy();

			await this.dataSource.transaction(async (manager) => {
				connectionLock.assertHealthy();
				const connectionRepository = manager.getRepository(BankConnection);
				const bankAccountRepository = manager.getRepository(BankAccount);
				const candidateConnection = await findOwnedConnection(connectionRepository, accountId, connectionId);

				// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": lock the owner's account row, the imported-files connection, pending rows, then the connection.
				await manager.query('SELECT "id" FROM "accounts" WHERE "id" = $1 FOR UPDATE', [accountId]);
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

				if (!connection) throw new NotFoundException(BANKING_CONNECTION_NOT_FOUND);
				const isDestructive = await this.assertRemovable(connection, removal, bankAccountRepository);

				if (isDestructive) {
					const pendingConnectionIds = pendingConnections.map((pendingConnection) => pendingConnection.id);
					authorizationConnectionIdsToClean = [connectionId, ...pendingConnectionIds];
					if (pendingConnectionIds.length > 0) {
						await connectionRepository.update(
							{id: In(pendingConnectionIds), status: BANK_CONNECTION_STATUSES.PENDING_AUTHORIZATION},
							{status: BANK_CONNECTION_STATUSES.CANCELLED, authorizationStateHash: null},
						);
					}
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
				// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": switching bank sync off records its sessions itself; only one the row still names is recorded here.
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
			});
			deletionCommitted = true;
		} finally {
			if (deletionCommitted) {
				try {
					await this.authorizationStateService.removeForConnections(authorizationConnectionIdsToClean);
				} catch (error) {
					this.logger.warn(`Banking authorization cleanup failed: ${safeErrorCode(error)}`);
				}
			}

			await releaseLockSafely(connectionLock, this.logger, 'Banking synchronization lock release failed');
		}

		await this.derivedDataRefresh.refresh(accountId, {kind: 'removal'});
	}

	// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": a kept account keeps its hash, takes its IBAN's imported-files identity if free, and records its bank.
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
		if (!fileConnection) throw new NotFoundException(BANKING_CONNECTION_NOT_FOUND);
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
			const reported = account.currentBalanceAmount !== null && account.balanceUpdatedAt !== null;
			await bankAccountRepository
				.createQueryBuilder()
				.update()
				.set({
					bankConnection: {id: fileConnection.id},
					providerAccountId,
					...namedBank(connection.aspspName),
					statedBalanceAmount: reported ? account.currentBalanceAmount : null,
					statedBalanceDate: reported ? dateInTimeZone(account.balanceUpdatedAt!, owner.timeZone) : null,
				})
				.where('"id" = :id', {id: account.id})
				.andWhere(
					'"bankConnectionId" IN (SELECT "id" FROM "bank_connections" WHERE "id" = :connectionId AND "accountId" = :ownerId)',
					{connectionId: connection.id, ownerId},
				)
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
			throw new ConflictException(BANKING_CONNECTION_NOT_REMOVABLE);
		}
		if (isDestructive && !keepsAccounts(connection, {keepAccounts}) && confirmation !== 'DELETE') {
			throw new BadRequestException(BANKING_CONNECTION_REMOVAL_CONFIRMATION_REQUIRED);
		}
		if (!isDestructive && (await bankAccountRepository.count({where: {bankConnection: {id: connection.id}}})) > 0) {
			throw new ConflictException(BANKING_CONNECTION_NOT_REMOVABLE);
		}
		return isDestructive;
	}
}
