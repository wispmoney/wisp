import {
	BadRequestException,
	ConflictException,
	HttpException,
	Injectable,
	InternalServerErrorException,
	Logger,
	RequestTimeoutException,
	ServiceUnavailableException,
} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankSyncRun as BankSyncRunResponse, BankSyncStatus} from '@wisp/contracts';
import {isIP} from 'node:net';
import {DataSource, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';

import {
	BANKING_CONNECTION_NOT_AUTHORIZED,
	BANKING_CONNECTION_SESSION_UNAVAILABLE,
	BANKING_CONSENT_EXPIRED,
	BANKING_FAILED_SYNC_ERROR,
	BANKING_INTERNAL_ERROR,
	BANKING_PERSISTENCE_SYNC_ERROR,
	BANKING_REFRESH_CONTEXT_UNAVAILABLE,
	BANKING_SELECTED_BANK_UNAVAILABLE,
	BANKING_SERVICE_UNAVAILABLE,
} from '../api/constants/banking-messages.constants';
import {BankAccountBalance} from '../bank-account-balance.entity';
import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {
	BankSyncFailure,
	BankSyncRetryCall,
	INTERRUPTED_SYNC_CODE,
	describeBankSyncFailures,
	safeErrorStack,
	toBankSyncFailure,
} from '../bank-sync-failure';
import {BankSyncRun} from '../bank-sync-run.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {
	addDays,
	normalizeBankCode,
	safeErrorName,
	selectPreferredBalance,
	toDateOnly,
	truncate,
} from '../banking.utils';
import {
	EnableBankingBalance,
	EnableBankingPsuContext,
	EnableBankingTransaction,
	EnableBankingTransactionFetchOptions,
} from '../enable-banking.types';
import {BankingEncryptionError} from '../errors/banking-encryption.error';
import {BankingSyncCooldownError} from '../errors/banking-sync-cooldown.error';
import {BankingSyncOwnershipLostError} from '../errors/banking-sync-ownership-lost.error';
import {FileConnectionNotSyncableException} from '../errors/file-connection-not-syncable.exception';
import {INCREMENTAL_OVERLAP_DAYS} from '../sync-coverage';
import {
	SyncCall,
	SyncRateLimit,
	SyncRunEvidence,
	SyncRunOutcome,
	SyncRunUpdate,
	consentExpiredConnectionUpdate,
	decideCancelledRunOutcome,
	decideSyncRunOutcome,
	decideUnsavedRun,
	syncCallFailureClass,
	syncRunStopped,
	unsavedRunConnectionUpdate,
} from '../sync-run-outcome';
import {AccountHistoryWriterService, RecordedBankFetch} from './account-history-writer.service';
import {AspspCatalogService} from './aspsp-catalog.service';
import {BankTransactionPersistenceService} from './bank-transaction-persistence.service';
import {BankingConnectionLock, BankingConnectionLockService} from './banking-connection-lock.service';
import {BankingEncryptionService} from './banking-encryption.service';
import {
	BANKING_FOREGROUND_REFRESH_MIN_INTERVAL_MS,
	BANKING_UNATTENDED_HISTORY_DAYS,
	BANK_CONNECTION_PROVIDERS,
	BANK_CONNECTION_STATUSES,
	BANK_SYNC_STATUSES,
	resolveDurationMs,
} from './banking-sync.constants';
import {DerivedDataRefreshService} from './derived-data-refresh.service';
import {EnableBankingClient, EnableBankingClientError} from './enable-banking.client';
import {findOwnedConnection} from './find-owned-connection';

type AccountFetchResult = {
	bankAccount: BankAccount;
	balances: EnableBankingBalance[];
	/** Every fetched row; after a failed later page, the rows of the pages before it. */
	transactions: EnableBankingTransaction[];
	balancesSucceeded: boolean;
	/** Every transaction page was fetched, so the account's watermark may advance. */
	transactionsSucceeded: boolean;
	/** Every page was fetched and every row read, so pending rows the fetch did not return are gone. */
	transactionsComplete: boolean;
	transactionsFetchOptions: EnableBankingTransactionFetchOptions;
};

type SyncFetchResult = {
	accounts: AccountFetchResult[];
	knownAccounts: BankAccount[];
	authoritativeAccountIds: Set<string> | null;
	/** The date a complete transactions fetch covers, in the app's time zone. */
	fetchedThrough: string;
};

type PersistSyncResult = {
	transactionsAdded: number;
	change: RecordedBankFetch['change'];
};

@Injectable()
export class BankingSyncService {
	private readonly logger = new Logger(BankingSyncService.name);
	private readonly bankingIntegrationEnabled: boolean;

	constructor(
		@InjectRepository(BankConnection)
		private readonly bankConnectionRepository: Repository<BankConnection>,
		@InjectRepository(BankAccount)
		private readonly bankAccountRepository: Repository<BankAccount>,
		@InjectRepository(BankSyncRun)
		private readonly bankSyncRunRepository: Repository<BankSyncRun>,
		private readonly dataSource: DataSource,
		private readonly enableBankingClient: EnableBankingClient,
		private readonly encryptionService: BankingEncryptionService,
		private readonly connectionLockService: BankingConnectionLockService,
		private readonly configurationService: ConfigurationService,
		private readonly bankTransactionPersistenceService: BankTransactionPersistenceService,
		private readonly aspspCatalogService: AspspCatalogService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
	) {
		this.bankingIntegrationEnabled = configurationService.get('BANKING_INTEGRATION_ENABLED') !== false;
	}

	async synchronizeAutomatically(connectionId: BankConnection['id']): Promise<BankSyncRunResponse | null> {
		if (!this.bankingIntegrationEnabled) return null;

		const connection = await this.bankConnectionRepository.findOne({
			where: {id: connectionId},
			relations: {account: true},
		});
		if (
			!connection ||
			!connection.account.bankSyncEnabled ||
			connection.provider === BANK_CONNECTION_PROVIDERS.FILE ||
			connection.status !== BANK_CONNECTION_STATUSES.AUTHORIZED
		) {
			return null;
		}

		return this.runSynchronization(connection.account.id, connectionId);
	}

	/** Resolves null when the connection synchronized too recently to contact the bank again. */
	async synchronizeManually(
		accountId: Account['id'],
		connectionId: BankConnection['id'],
		psu: EnableBankingPsuContext,
		signal: AbortSignal,
	): Promise<BankSyncRunResponse | null> {
		if (!this.bankingIntegrationEnabled) throw new ServiceUnavailableException(BANKING_SERVICE_UNAVAILABLE);
		const connection = await findOwnedConnection(this.bankConnectionRepository, accountId, connectionId);
		if (connection.provider === BANK_CONNECTION_PROVIDERS.FILE) throw new FileConnectionNotSyncableException();
		return this.runSynchronization(accountId, connectionId, psu, signal);
	}

	private async runSynchronization(
		accountId: Account['id'],
		connectionId: BankConnection['id'],
		psu?: EnableBankingPsuContext,
		requestSignal?: AbortSignal,
	): Promise<BankSyncRunResponse | null> {
		const lease = await this.connectionLockService.acquire(connectionId);
		const stopRenewal = () => lease.stop();
		requestSignal?.addEventListener('abort', stopRenewal, {once: true});
		const lockLease: BankingConnectionLock = {
			...lease,
			signal: requestSignal ? AbortSignal.any([lease.signal, requestSignal]) : lease.signal,
			assertHealthy: () => {
				lease.assertHealthy();
				if (requestSignal?.aborted) throw new RequestTimeoutException(BANKING_FAILED_SYNC_ERROR);
			},
		};

		try {
			lockLease.assertHealthy();
			const connection = await findOwnedConnection(this.bankConnectionRepository, accountId, connectionId);
			if (!psu && !this.isAutomaticSyncEligible(connection)) return null;
			const providerSessionId = await this.validateConnection(connection, lockLease);
			if (psu) {
				const now = Date.now();
				if (
					connection.syncStatus === BANK_SYNC_STATUSES.RATE_LIMITED &&
					connection.nextSyncAt &&
					connection.nextSyncAt.getTime() > now
				) {
					throw new BankingSyncCooldownError(Math.ceil((connection.nextSyncAt.getTime() - now) / 1000));
				}
				if (
					connection.lastSyncedAt &&
					now - connection.lastSyncedAt.getTime() < BANKING_FOREGROUND_REFRESH_MIN_INTERVAL_MS
				) {
					return null;
				}
				psu = await this.resolveManualPsuContext(connection, psu, lockLease.signal);
			}
			let run: BankSyncRun | undefined;
			let syncStartedAt: Date | undefined;
			const evidence: SyncRunEvidence & {calls: SyncCall[]} = {calls: []};
			let committed = false;

			try {
				lockLease.assertHealthy();
				const startedAt = new Date();
				// The lease makes this run the only one: a RUNNING row left by a crashed process is taken over, and the
				// new syncStartedAt fences out anything that process might still write.
				const claimResult = await this.bankConnectionRepository.update(
					{
						id: connection.id,
						status: BANK_CONNECTION_STATUSES.AUTHORIZED,
						providerSessionId: connection.providerSessionId as string,
					},
					{syncStatus: BANK_SYNC_STATUSES.RUNNING, syncStartedAt: startedAt},
				);
				if (claimResult.affected === 0) throw new BankingSyncOwnershipLostError();
				syncStartedAt = startedAt;
				await this.finishInterruptedRuns(connection.id, startedAt);
				lockLease.assertHealthy();

				const bankAccounts = await this.bankAccountRepository.find({
					where: {bankConnection: {id: connection.id}},
					order: {createdAt: 'ASC', id: 'ASC'},
				});
				const requestedTo = dateInAppTimeZone(new Date());
				// A foreground refresh is always full; an automatic one repeats only what the last run failed, if anything.
				const retryCalls = psu ? null : connection.syncRetryCalls;
				const pendingStarts = await this.bankTransactionPersistenceService.findPendingTransactionStarts(
					this.dataSource.getRepository(BankTransaction),
					accountId,
					bankAccounts.map(({id}) => id),
				);
				const requestedFrom = this.getRequestedFrom(bankAccounts, retryCalls, requestedTo, pendingStarts);

				run = await this.bankSyncRunRepository.save(
					this.bankSyncRunRepository.create({
						bankConnection: {id: connection.id},
						status: BANK_SYNC_STATUSES.RUNNING,
						requestedFrom,
						requestedTo,
					}),
				);

				let fetchResult: SyncFetchResult;
				try {
					fetchResult = await this.fetchAccounts(
						connection.id,
						bankAccounts,
						providerSessionId,
						requestedTo,
						pendingStarts,
						retryCalls,
						lockLease,
						evidence.calls,
						psu,
					);
				} catch (error) {
					lockLease.assertHealthy();
					this.logger.warn(
						`Bank synchronization run ${run.id} failed unexpectedly: ${safeErrorStack(error)}`,
					);
					evidence.fetchError = error;
					fetchResult = {
						accounts: [],
						knownAccounts: bankAccounts,
						authoritativeAccountIds: null,
						fetchedThrough: requestedTo,
					};
				}
				lockLease.assertHealthy();

				const finishedAt = new Date();
				const outcome = decideSyncRunOutcome(evidence, retryCalls !== null, connection, {
					finishedAt,
					backgroundIntervalMs: this.getBackgroundIntervalMs(),
				});
				let persistenceResult: PersistSyncResult;
				try {
					persistenceResult = await this.persistSync(
						connection,
						lease,
						run,
						fetchResult,
						outcome,
						finishedAt,
						syncStartedAt,
					);
				} catch (error) {
					await this.derivedDataRefresh.refresh(accountId, {kind: 'failed-sync-write'});
					throw error;
				}
				committed = true;
				this.logFailures(run.id, connection.id, outcome.run.status, outcome.run.failures);
				await this.derivedDataRefresh.refresh(accountId, persistenceResult.change);

				// The run is committed: a lease blip or a disconnect from here on must not report it as failed.
				const completedRun = await this.bankSyncRunRepository.findOneBy({id: run.id});
				// Gone with its connection, which a deletion removed after the write.
				if (!completedRun) throw new BankingSyncOwnershipLostError();

				return this.toSyncRunResponse(completedRun, persistenceResult.transactionsAdded, outcome.rateLimit);
			} catch (error) {
				if (committed) {
					// The finished run already holds its outcome; only the response failed.
					this.logger.warn(
						`Bank synchronization run ${run?.id} could not be reported: ${safeErrorStack(error)}`,
					);
				} else {
					const cancelled = requestSignal?.aborted === true;
					if (!cancelled && !(error instanceof HttpException)) {
						this.logger.warn(
							`Bank synchronization${run ? ` run ${run.id}` : ''} for connection ${connection.id} could not finish: ${safeErrorStack(error)}`,
						);
					}
					try {
						if (cancelled) {
							await this.markCancelledRefresh(connection, evidence, run?.id, syncStartedAt);
						} else {
							await this.markUnsavedRun(connection.id, evidence, error, run?.id, syncStartedAt);
						}
					} catch (failureError) {
						this.logger.warn(
							`Bank synchronization failure could not be recorded: ${safeErrorName(failureError)}`,
						);
					}
				}

				if (error instanceof HttpException) throw error;
				throw new InternalServerErrorException(BANKING_PERSISTENCE_SYNC_ERROR);
			}
		} finally {
			requestSignal?.removeEventListener('abort', stopRenewal);
			lockLease.stop();
			try {
				await lockLease.release();
			} catch {
				this.logger.warn('Bank synchronization lock release failed.');
			}
		}
	}

	private async resolveManualPsuContext(
		connection: BankConnection,
		psu: EnableBankingPsuContext,
		signal: AbortSignal,
	): Promise<EnableBankingPsuContext> {
		const aspsps = await this.aspspCatalogService.getAspsps(connection.aspspCountry, signal);
		const aspsp = aspsps.find(
			({name, country}) => name === connection.aspspName && country === connection.aspspCountry,
		);
		if (!aspsp) throw new BadRequestException(BANKING_SELECTED_BANK_UNAVAILABLE);
		const userAgent = psu.userAgent?.trim() || undefined;
		const supportedHeaders = new Map<string, string | undefined>([
			['psu-ip-address', isIP(psu.ipAddress) ? psu.ipAddress : undefined],
			['psu-user-agent', userAgent],
		]);
		if (
			!supportedHeaders.get('psu-ip-address') ||
			(aspsp.requiredPsuHeaders ?? []).some((header) => !supportedHeaders.get(header.toLowerCase()))
		) {
			throw new BadRequestException(BANKING_REFRESH_CONTEXT_UNAVAILABLE);
		}
		return {ipAddress: psu.ipAddress, userAgent};
	}

	private isAutomaticSyncEligible(
		connection: Pick<BankConnection, 'status' | 'nextSyncAt'>,
		now = new Date(),
	): boolean {
		return (
			connection.status === BANK_CONNECTION_STATUSES.AUTHORIZED &&
			connection.nextSyncAt !== null &&
			connection.nextSyncAt <= now
		);
	}

	private async validateConnection(connection: BankConnection, lockLease: BankingConnectionLock): Promise<string> {
		if (connection.status !== BANK_CONNECTION_STATUSES.AUTHORIZED) {
			throw new ConflictException(BANKING_CONNECTION_NOT_AUTHORIZED);
		}

		if (!connection.providerSessionId) {
			throw new ConflictException(BANKING_CONNECTION_SESSION_UNAVAILABLE);
		}

		let providerSessionId: string;
		try {
			providerSessionId = this.encryptionService.decrypt(connection.providerSessionId);
		} catch (error) {
			if (error instanceof BankingEncryptionError) {
				throw new ConflictException(BANKING_CONNECTION_SESSION_UNAVAILABLE);
			}
			throw new InternalServerErrorException(BANKING_INTERNAL_ERROR);
		}

		if (!connection.consentValidUntil || connection.consentValidUntil.getTime() <= Date.now()) {
			lockLease.assertHealthy();
			const result = await this.bankConnectionRepository.update(
				{
					id: connection.id,
					status: BANK_CONNECTION_STATUSES.AUTHORIZED,
					providerSessionId: connection.providerSessionId,
				},
				consentExpiredConnectionUpdate(),
			);
			if (result.affected === 0) throw new BankingSyncOwnershipLostError();
			lockLease.assertHealthy();
			throw new ConflictException(BANKING_CONSENT_EXPIRED);
		}

		return providerSessionId;
	}

	/**
	 * Each account's own window: its longest history until one fetch completed, then from that fetch's date minus
	 * the overlap, or from its oldest pending row when that is earlier, so a complete fetch shows which pending rows
	 * are gone. A start older than banks serve without the user present asks for the longest history from that
	 * start instead, which returns what the bank still has rather than failing the request.
	 */
	private getTransactionFetchOptions(
		bankAccount: BankAccount,
		today: string,
		pendingStart: string | undefined,
	): EnableBankingTransactionFetchOptions {
		if (!bankAccount.transactionsFetchedThrough) return {strategy: 'longest'};
		const overlapStart = addDays(bankAccount.transactionsFetchedThrough, -INCREMENTAL_OVERLAP_DAYS);
		const dateFrom = pendingStart && pendingStart < overlapStart ? pendingStart : overlapStart;
		if (dateFrom < addDays(today, -BANKING_UNATTENDED_HISTORY_DAYS)) return {strategy: 'longest', dateFrom};
		return {strategy: 'default', dateFrom};
	}

	private getRequestedFrom(
		bankAccounts: BankAccount[],
		retryCalls: BankSyncRetryCall[] | null,
		today: string,
		pendingStarts: ReadonlyMap<string, string>,
	): string | null {
		const starts = bankAccounts
			.filter(
				(bankAccount) =>
					bankAccount.isActive &&
					(!retryCalls ||
						retryCalls.some(
							(call) => call.kind === 'transactions' && call.bankAccountId === bankAccount.id,
						)),
			)
			.map(
				(bankAccount) =>
					this.getTransactionFetchOptions(bankAccount, today, pendingStarts.get(bankAccount.id)).dateFrom,
			);
		if (!starts.length || starts.includes(undefined)) return null;
		return (starts as string[]).sort()[0];
	}

	/** Pushes each provider call to `calls` as it ends, so a run cut short still knows the calls it made. */
	private async fetchAccounts(
		connectionId: BankConnection['id'],
		bankAccounts: BankAccount[],
		providerSessionId: string,
		today: string,
		pendingStarts: ReadonlyMap<string, string>,
		retryCalls: BankSyncRetryCall[] | null,
		lockLease: BankingConnectionLock,
		calls: SyncCall[],
		psu?: EnableBankingPsuContext,
	): Promise<SyncFetchResult> {
		const accounts: AccountFetchResult[] = [];
		let authoritativeAccountIds: Set<string> | null = null;
		const stopped = () => syncRunStopped(calls);
		// A targeted retry repeats only the calls the previous run failed; the bank counts every unattended call.
		const wanted = (kind: BankSyncRetryCall['kind'], bankAccountId: string | null) =>
			!retryCalls || retryCalls.some((call) => call.kind === kind && call.bankAccountId === bankAccountId);
		const recordFailure = (call: SyncCall & {error: unknown}) => {
			lockLease.assertHealthy();
			calls.push(call);
			const failureClass = syncCallFailureClass(call.error);
			if (failureClass === 'unexpected') {
				this.logger.warn(
					`Bank synchronization ${call.kind} request failed unexpectedly for connection ${connectionId}: ${safeErrorStack(call.error)}`,
				);
			} else if (failureClass === 'application_auth') {
				// Every connection's sync fails the same way until Wisp's credentials, key or clock are fixed.
				this.logger.error(
					`Enable Banking refused Wisp's application credentials during the ${call.kind} request for connection ${connectionId}: ${describeBankSyncFailures([toBankSyncFailure(call.error, call.kind, call.bankAccountId)])}`,
				);
			}
		};

		if (wanted('session', null)) {
			try {
				const sessionAccounts = await this.enableBankingClient.getSessionAccounts(
					providerSessionId,
					lockLease.signal,
					...(psu ? [psu] : []),
				);
				lockLease.assertHealthy();

				if (sessionAccounts.status !== BANK_CONNECTION_STATUSES.AUTHORIZED) {
					throw new EnableBankingClientError('provider_session_not_authorized');
				}

				authoritativeAccountIds = new Set(sessionAccounts.accountIds);
				calls.push({kind: 'session', bankAccountId: null});
			} catch (error) {
				recordFailure({kind: 'session', bankAccountId: null, error});
			}
		}

		for (const bankAccount of bankAccounts) {
			if (stopped()) break;
			lockLease.assertHealthy();
			if (authoritativeAccountIds && !authoritativeAccountIds.has(bankAccount.providerAccountId)) continue;
			if (!authoritativeAccountIds && !bankAccount.isActive) continue;
			const fetchBalances = wanted('balances', bankAccount.id);
			const fetchTransactions = wanted('transactions', bankAccount.id);
			if (!fetchBalances && !fetchTransactions) continue;

			let balances: EnableBankingBalance[] = [];
			let transactions: EnableBankingTransaction[] = [];
			let balancesSucceeded = false;
			let transactionsSucceeded = false;
			let transactionsComplete = false;
			const fetchOptions = this.getTransactionFetchOptions(bankAccount, today, pendingStarts.get(bankAccount.id));

			if (fetchBalances) {
				try {
					balances = await this.enableBankingClient.getAccountBalances(
						bankAccount.providerAccountId,
						lockLease.signal,
						...(psu ? [psu] : []),
					);
					lockLease.assertHealthy();
					balancesSucceeded = true;
					calls.push({kind: 'balances', bankAccountId: bankAccount.id});
				} catch (error) {
					recordFailure({kind: 'balances', bankAccountId: bankAccount.id, error});
				}
			}

			if (fetchTransactions && !stopped()) {
				try {
					const fetched = await this.enableBankingClient.getAccountTransactions(
						bankAccount.providerAccountId,
						fetchOptions,
						lockLease.signal,
						...(psu ? [psu] : []),
					);
					lockLease.assertHealthy();
					transactions = fetched.transactions;
					transactionsSucceeded = true;
					transactionsComplete = fetched.unparseableCount === 0;
					// The readable rows are still imported; unreadable ones leave the account's history incomplete.
					calls.push({
						kind: 'transactions',
						bankAccountId: bankAccount.id,
						transactionsReceived: transactions.length,
						unparseableTransactions: fetched.unparseableCount,
					});
				} catch (error) {
					// Pages fetched before the failure are imported; the watermark stays until a fetch completes.
					const partial = error instanceof EnableBankingClientError ? error.partialTransactions : undefined;
					recordFailure({
						kind: 'transactions',
						bankAccountId: bankAccount.id,
						error,
						transactionsReceived: partial?.transactions.length ?? 0,
						unparseableTransactions: partial?.unparseableCount ?? 0,
					});
					if (partial) transactions = partial.transactions;
				}
			}

			accounts.push({
				bankAccount,
				balances,
				transactions,
				balancesSucceeded,
				transactionsSucceeded,
				transactionsComplete,
				transactionsFetchOptions: fetchOptions,
			});

			if (stopped()) break;
			lockLease.assertHealthy();
		}

		return {accounts, knownAccounts: bankAccounts, authoritativeAccountIds, fetchedThrough: today};
	}

	private async persistSync(
		connection: BankConnection,
		lease: BankingConnectionLock,
		run: BankSyncRun,
		fetchResult: SyncFetchResult,
		outcome: SyncRunOutcome,
		finishedAt: Date,
		syncStartedAt: Date,
	): Promise<PersistSyncResult> {
		let transactionsAdded = 0;
		const persistedTransactionIds: string[] = [];
		const formerCounterpartIds: string[] = [];
		// The run already holds the connection's sync lease.
		await this.accountHistoryWriter.write(connection.accountId, {heldLeases: [lease]}, async (write) => {
			const {manager} = write;
			const connectionRepository = manager.getRepository(BankConnection);
			const runRepository = manager.getRepository(BankSyncRun);
			const balanceRepository = manager.getRepository(BankAccountBalance);
			const bankAccountRepository = manager.getRepository(BankAccount);
			const ownershipCriteria = {
				id: connection.id,
				accountId: connection.accountId,
				syncStatus: BANK_SYNC_STATUSES.RUNNING,
				syncStartedAt,
			};
			// The connection before its accounts and rows, as account deletion locks them.
			const ownedConnection = await connectionRepository.findOne({
				where: ownershipCriteria,
				lock: {mode: 'pessimistic_write'},
			});
			if (!ownedConnection) throw new BankingSyncOwnershipLostError();
			const observedAt = new Date();

			if (fetchResult.authoritativeAccountIds) {
				for (const bankAccount of fetchResult.knownAccounts) {
					const isActive = fetchResult.authoritativeAccountIds.has(bankAccount.providerAccountId);
					if (bankAccount.isActive === isActive) continue;

					await bankAccountRepository.update({id: bankAccount.id}, {isActive});
				}
			}

			for (const accountResult of fetchResult.accounts) {
				if (accountResult.balancesSucceeded && accountResult.balances.length > 0) {
					await balanceRepository.insert(
						accountResult.balances.map((balance) =>
							this.toBalanceValues(accountResult.bankAccount, run, balance, observedAt),
						),
					);
				}

				const recorded = await this.accountHistoryWriter.recordBankFetch(write, {
					bankAccount: accountResult.bankAccount,
					connection,
					transactions: accountResult.transactions,
					fetchOptions: accountResult.transactionsFetchOptions,
					succeeded: accountResult.transactionsSucceeded,
					complete: accountResult.transactionsComplete,
					fetchedThrough: fetchResult.fetchedThrough,
				});
				transactionsAdded += recorded.transactionsAdded;
				persistedTransactionIds.push(...recorded.change.writtenIds);
				formerCounterpartIds.push(...recorded.change.formerCounterpartIds);

				if (accountResult.balancesSucceeded && accountResult.balances.length > 0) {
					const preferredBalance = selectPreferredBalance(accountResult.balances);
					if (preferredBalance) {
						await bankAccountRepository.update(
							{id: accountResult.bankAccount.id},
							{
								currentBalanceAmount: preferredBalance.amount,
								currentBalanceType: truncate(preferredBalance.balanceType, 32),
								balanceUpdatedAt: this.toDateTime(preferredBalance.lastChangeDateTime) ?? observedAt,
							},
						);
					}
				}
			}

			await runRepository.update(
				{id: run.id},
				{
					status: outcome.run.status,
					finishedAt,
					accountsFetched: fetchResult.accounts.filter(
						(account) =>
							account.balancesSucceeded ||
							account.transactionsSucceeded ||
							account.transactions.length > 0,
					).length,
					balancesFetched: fetchResult.accounts.reduce(
						(count, account) => count + (account.balancesSucceeded ? account.balances.length : 0),
						0,
					),
					transactionsFetched: fetchResult.accounts.reduce(
						(count, account) => count + account.transactions.length,
						0,
					),
					errorMessage: outcome.run.errorMessage,
					failures: outcome.run.failures.length ? outcome.run.failures : null,
				},
			);

			const connectionUpdateResult = await connectionRepository.update(ownershipCriteria, outcome.connection);
			if (connectionUpdateResult.affected === 0) throw new BankingSyncOwnershipLostError();
		});

		return {
			transactionsAdded,
			change: {
				kind: 'sync-write',
				writtenIds: [...new Set(persistedTransactionIds)],
				formerCounterpartIds: [...new Set(formerCounterpartIds)],
			},
		};
	}

	private getBackgroundIntervalMs(): number {
		return resolveDurationMs(this.configurationService.get('BANKING_SYNC_INTERVAL'), 'BANKING_SYNC_INTERVAL');
	}

	private logFailures(
		runId: string,
		connectionId: string,
		status: string,
		failures: readonly BankSyncFailure[],
	): void {
		if (!failures.length) return;
		this.logger.warn(
			`Bank synchronization run ${runId} for connection ${connectionId} finished ${status}: ${describeBankSyncFailures(failures)}`,
		);
	}

	/** Fails the connection's runs still marked RUNNING: they belong to a process that stopped before finishing. */
	private async finishInterruptedRuns(connectionId: string, finishedAt: Date): Promise<void> {
		const result = await this.bankSyncRunRepository.update(
			{bankConnection: {id: connectionId}, status: BANK_SYNC_STATUSES.RUNNING},
			{
				status: BANK_SYNC_STATUSES.FAILED,
				finishedAt,
				errorMessage: BANKING_FAILED_SYNC_ERROR,
				failures: [
					{
						kind: 'interrupted',
						bankAccountId: null,
						code: INTERRUPTED_SYNC_CODE,
						httpStatus: null,
						retryAfter: false,
					},
				],
			},
		);
		if (result.affected) {
			this.logger.warn(
				`Bank synchronization for connection ${connectionId} finished ${result.affected} interrupted run(s) as FAILED.`,
			);
		}
	}

	private async markCancelledRefresh(
		connection: BankConnection,
		evidence: SyncRunEvidence,
		runId?: string,
		syncStartedAt?: Date,
	): Promise<void> {
		const outcome = decideCancelledRunOutcome(evidence, connection, {
			finishedAt: new Date(),
			backgroundIntervalMs: this.getBackgroundIntervalMs(),
		});
		await this.recordUnfinishedRun(connection.id, outcome.run, runId);
		if (!syncStartedAt) return;
		await this.bankConnectionRepository.update(
			{id: connection.id, syncStatus: BANK_SYNC_STATUSES.RUNNING, syncStartedAt},
			outcome.connection,
		);
	}

	private async markUnsavedRun(
		connectionId: string,
		evidence: SyncRunEvidence,
		error: unknown,
		runId?: string,
		syncStartedAt?: Date,
	): Promise<void> {
		await this.recordUnfinishedRun(connectionId, decideUnsavedRun(evidence, error), runId);
		if (!syncStartedAt) return;
		const connectionCriteria = {id: connectionId, syncStatus: BANK_SYNC_STATUSES.RUNNING, syncStartedAt};
		const connection = await this.bankConnectionRepository.findOne({where: connectionCriteria});
		if (!connection) return;
		await this.bankConnectionRepository.update(
			connectionCriteria,
			unsavedRunConnectionUpdate(connection, {
				finishedAt: new Date(),
				backgroundIntervalMs: this.getBackgroundIntervalMs(),
			}),
		);
	}

	private async recordUnfinishedRun(connectionId: string, run: SyncRunUpdate, runId?: string): Promise<void> {
		if (!runId) return;
		this.logFailures(runId, connectionId, run.status, run.failures);
		await this.bankSyncRunRepository.update(
			{id: runId, status: BANK_SYNC_STATUSES.RUNNING},
			{...run, finishedAt: new Date()},
		);
	}

	private toBalanceValues(
		bankAccount: BankAccount,
		run: BankSyncRun,
		balance: EnableBankingBalance,
		observedAt: Date,
	) {
		return {
			bankAccountId: bankAccount.id,
			bankSyncRunId: run.id,
			name: truncate(balance.name, 255),
			balanceType: truncate(balance.balanceType, 32) ?? 'UNKNOWN',
			amount: balance.amount,
			currency: normalizeBankCode(balance.currency),
			lastChangeDateTime: this.toDateTime(balance.lastChangeDateTime),
			referenceDate: toDateOnly(balance.referenceDate),
			lastCommittedTransaction: truncate(balance.lastCommittedTransaction, 255),
			observedAt,
		};
	}

	private toSyncRunResponse(
		run: BankSyncRun,
		transactionsAdded: number,
		rateLimit: SyncRateLimit | null,
	): BankSyncRunResponse {
		return {
			id: run.id,
			// Written only from BANK_SYNC_STATUSES.
			status: run.status as BankSyncStatus,
			startedAt: run.startedAt.toISOString(),
			finishedAt: run.finishedAt?.toISOString() ?? null,
			requestedFrom: run.requestedFrom,
			requestedTo: run.requestedTo,
			accountsFetched: run.accountsFetched,
			balancesFetched: run.balancesFetched,
			transactionsFetched: run.transactionsFetched,
			transactionsAdded,
			errorMessage: run.errorMessage,
			rateLimitSource: rateLimit?.source ?? null,
			retryAfterSeconds: rateLimit?.retryAfterSeconds ?? null,
		};
	}

	private toDateTime(value: string | undefined): Date | null {
		if (!value) return null;
		const date = new Date(value);
		return Number.isNaN(date.getTime()) ? null : date;
	}
}
