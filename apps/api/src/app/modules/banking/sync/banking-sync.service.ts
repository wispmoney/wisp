import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankSyncRun as BankSyncRunResponse} from '@wisp/contracts';
import {isIP} from 'node:net';
import {DataSource, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {safeErrorName} from '@core/errors/safe-error-name';
import {WispError} from '@core/errors/wisp.error';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {
	BANKING_FOREGROUND_REFRESH_MIN_INTERVAL_MS,
	BANKING_UNATTENDED_HISTORY_DAYS,
	BANK_CONNECTION_PROVIDERS,
	BANK_CONNECTION_STATUSES,
	BANK_SYNC_STATUSES,
	resolveDurationMs,
} from '../banking-sync.constants';
import {AspspCatalogService} from '../connections/aspsp-catalog.service';
import {isBankingIntegrationEnabled} from '../connections/bank-connection.utils';
import {BankingEncryptionService} from '../connections/banking-encryption.service';
import {findOwnedConnection} from '../connections/find-owned-connection';
import {DerivedDataRefreshService} from '../derived-data-refresh.service';
import {BankingEncryptionError} from '../errors/banking-encryption.error';
import {bankingSyncCooldown} from '../errors/banking-sync-cooldown.error';
import {BankingSyncOwnershipLostError} from '../errors/banking-sync-ownership-lost.error';
import {bankSyncUnavailable, bankUnavailable, connectionError} from '../errors/banking.error';
import {FileConnectionNotSyncableError} from '../errors/file-connection-not-syncable.error';
import {AccountHistoryWriterService, RecordedBankFetch} from '../transactions/account-history-writer.service';
import {BankTransactionPersistenceService} from '../transactions/bank-transaction-persistence.service';
import {
	BankSyncFailure,
	BankSyncRetryCall,
	INTERRUPTED_SYNC_CODE,
	describeBankSyncFailures,
	safeErrorStack,
	toBankSyncFailure,
} from './bank-sync-failure';
import {BankSyncRun} from './bank-sync-run.entity';
import {BankingConnectionLock, BankingConnectionLockService} from './banking-connection-lock.service';
import {EnableBankingClient, EnableBankingClientError} from './enable-banking.client';
import {
	EnableBankingAspsp,
	EnableBankingBalance,
	EnableBankingPsuContext,
	EnableBankingTransaction,
	EnableBankingTransactionFetchOptions,
} from './enable-banking.types';
import {INCREMENTAL_OVERLAP_DAYS} from './sync-coverage';
import {
	SyncCall,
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
} from './sync-run-outcome';

type SyncLock = {
	lease: BankingConnectionLock;
	cancellableLease: BankingConnectionLock;
	release: () => Promise<void>;
};

type PreparedSync = {
	accountId: Account['id'];
	connection: BankConnection;
	providerSessionId: string;
	psu?: EnableBankingPsuContext;
	requestSignal?: AbortSignal;
	lock: SyncLock;
};

type ClaimedRun = {
	reached: 'claimed';
	syncStartedAt: Date;
	evidence: SyncRunEvidence & {calls: SyncCall[]};
};

type StartedRun = Omit<ClaimedRun, 'reached'> & {reached: 'started'; run: BankSyncRun};

type SyncProgress = {reached: 'prepared'} | ClaimedRun | StartedRun | {reached: 'saved'; run: BankSyncRun};

type UnsavedProgress = Exclude<SyncProgress, {reached: 'saved'}>;

type SyncPlan = {
	bankAccounts: BankAccount[];
	requestedFrom: string | null;
	requestedTo: string;
	retryCalls: BankSyncRetryCall[] | null;
	pendingStarts: ReadonlyMap<string, string>;
};

type AccountFetchRequest = Pick<SyncPlan, 'bankAccounts' | 'requestedTo' | 'pendingStarts' | 'retryCalls'> & {
	connectionId: BankConnection['id'];
	providerSessionId: string;
	lockLease: BankingConnectionLock;
	calls: SyncCall[];
	psu?: EnableBankingPsuContext;
};

type AccountFetchResult = {
	bankAccount: BankAccount;
	balances: EnableBankingBalance[];
	transactions: EnableBankingTransaction[];
	balancesSucceeded: boolean;
	transactionsSucceeded: boolean;
	transactionsComplete: boolean;
	transactionsFetchOptions: EnableBankingTransactionFetchOptions;
};

type SyncFetchResult = {
	accounts: AccountFetchResult[];
	knownAccounts: BankAccount[];
	authoritativeAccountIds: Set<string> | null;
	fetchedThrough: string;
};

type PersistSyncResult = {
	transactionsAdded: number;
	change: RecordedBankFetch['change'];
};

type SavedRun = PersistSyncResult & {outcome: SyncRunOutcome};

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
		this.bankingIntegrationEnabled = isBankingIntegrationEnabled(configurationService);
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

	async synchronizeManually(
		accountId: Account['id'],
		connectionId: BankConnection['id'],
		psu: EnableBankingPsuContext,
		signal: AbortSignal,
	): Promise<BankSyncRunResponse | null> {
		if (!this.bankingIntegrationEnabled) throw bankSyncUnavailable();
		const connection = await findOwnedConnection(this.bankConnectionRepository, accountId, connectionId);
		if (connection.provider === BANK_CONNECTION_PROVIDERS.FILE) throw new FileConnectionNotSyncableError();
		return this.runSynchronization(accountId, connectionId, psu, signal);
	}

	private async runSynchronization(
		accountId: Account['id'],
		connectionId: BankConnection['id'],
		psu?: EnableBankingPsuContext,
		requestSignal?: AbortSignal,
	): Promise<BankSyncRunResponse | null> {
		const lock = await this.takeLock(connectionId, requestSignal);
		try {
			const sync = await this.prepareSync(accountId, connectionId, lock, psu, requestSignal);
			if (!sync) return null;
			return await this.runPreparedSync(sync);
		} finally {
			await lock.release();
		}
	}

	private async runPreparedSync(sync: PreparedSync): Promise<BankSyncRunResponse> {
		const {accountId, connection} = sync;
		let progress: SyncProgress = {reached: 'prepared'};
		try {
			const claimed = (progress = await this.claimConnection(sync));
			await this.finishInterruptedRuns(connection.id, claimed.syncStartedAt);
			const plan = await this.planFetch(sync);
			const started = (progress = await this.startRun(sync, claimed, plan));
			const fetchResult = await this.fetchFromBank(sync, started, plan);
			const saved = await this.saveRun(sync, started, plan, fetchResult);
			progress = {reached: 'saved', run: started.run};
			this.logFailures(started.run.id, connection.id, saved.outcome.run.status, saved.outcome.run.failures);
			await this.derivedDataRefresh.refresh(accountId, saved.change);
			return await this.reportRun(started.run, saved);
		} catch (error) {
			await this.recordFailure(sync, progress, error);
			if (error instanceof WispError) throw error;
			throw connectionError(500, 'sync_not_saved');
		}
	}

	private async takeLock(connectionId: BankConnection['id'], requestSignal?: AbortSignal): Promise<SyncLock> {
		const lease = await this.connectionLockService.acquire(connectionId);
		const stopRenewal = () => lease.stop();
		requestSignal?.addEventListener('abort', stopRenewal, {once: true});
		return {
			lease,
			cancellableLease: {
				...lease,
				signal: requestSignal ? AbortSignal.any([lease.signal, requestSignal]) : lease.signal,
				assertHealthy: () => {
					lease.assertHealthy();
					if (requestSignal?.aborted) throw connectionError(408, 'sync_failed');
				},
			},
			release: async () => {
				requestSignal?.removeEventListener('abort', stopRenewal);
				lease.stop();
				try {
					await lease.release();
				} catch {
					this.logger.warn('Bank synchronization lock release failed.');
				}
			},
		};
	}

	private async prepareSync(
		accountId: Account['id'],
		connectionId: BankConnection['id'],
		lock: SyncLock,
		psu?: EnableBankingPsuContext,
		requestSignal?: AbortSignal,
	): Promise<PreparedSync | null> {
		const {cancellableLease} = lock;
		cancellableLease.assertHealthy();
		const connection = await findOwnedConnection(this.bankConnectionRepository, accountId, connectionId);
		if (!psu && !this.isAutomaticSyncEligible(connection)) return null;
		const providerSessionId = await this.validateConnection(connection, cancellableLease);
		const prepared = {accountId, connection, providerSessionId, requestSignal, lock};
		if (!psu) return prepared;

		const now = Date.now();
		this.refuseDuringCooldown(connection, now);
		if (this.syncedRecently(connection, now)) return null;
		return {...prepared, psu: await this.resolveManualPsuContext(connection, psu, cancellableLease)};
	}

	private refuseDuringCooldown({syncStatus, nextSyncAt}: BankConnection, now: number): void {
		if (syncStatus === BANK_SYNC_STATUSES.RATE_LIMITED && nextSyncAt && nextSyncAt.getTime() > now) {
			throw bankingSyncCooldown(Math.ceil((nextSyncAt.getTime() - now) / 1000));
		}
	}

	private syncedRecently({lastSyncedAt}: BankConnection, now: number): boolean {
		return lastSyncedAt !== null && now - lastSyncedAt.getTime() < BANKING_FOREGROUND_REFRESH_MIN_INTERVAL_MS;
	}

	private async claimConnection({connection, lock}: PreparedSync): Promise<ClaimedRun> {
		lock.cancellableLease.assertHealthy();
		const syncStartedAt = new Date();
		const claimResult = await this.bankConnectionRepository.update(
			{
				id: connection.id,
				status: BANK_CONNECTION_STATUSES.AUTHORIZED,
				providerSessionId: connection.providerSessionId as string,
			},
			{syncStatus: BANK_SYNC_STATUSES.RUNNING, syncStartedAt},
		);
		if (claimResult.affected === 0) throw new BankingSyncOwnershipLostError();
		return {reached: 'claimed', syncStartedAt, evidence: {calls: []}};
	}

	private async planFetch({accountId, connection, psu, lock}: PreparedSync): Promise<SyncPlan> {
		lock.cancellableLease.assertHealthy();
		const bankAccounts = await this.bankAccountRepository.find({
			where: {bankConnection: {id: connection.id}},
			order: {createdAt: 'ASC', id: 'ASC'},
		});
		const requestedTo = dateInAppTimeZone(new Date());
		const retryCalls = psu ? null : connection.syncRetryCalls;
		const pendingStarts = await this.bankTransactionPersistenceService.findPendingTransactionStarts(
			this.dataSource.getRepository(BankTransaction),
			accountId,
			bankAccounts.map(({id}) => id),
		);
		const requestedFrom = this.getRequestedFrom(bankAccounts, retryCalls, requestedTo, pendingStarts);
		return {bankAccounts, requestedFrom, requestedTo, retryCalls, pendingStarts};
	}

	private async startRun(
		{connection}: PreparedSync,
		claimed: ClaimedRun,
		{requestedFrom, requestedTo}: SyncPlan,
	): Promise<StartedRun> {
		const run = await this.bankSyncRunRepository.save(
			this.bankSyncRunRepository.create({
				bankConnection: {id: connection.id},
				status: BANK_SYNC_STATUSES.RUNNING,
				requestedFrom,
				requestedTo,
			}),
		);
		return {...claimed, reached: 'started', run};
	}

	private async fetchFromBank(
		{connection, providerSessionId, psu, lock}: PreparedSync,
		{run, evidence}: StartedRun,
		{bankAccounts, requestedTo, pendingStarts, retryCalls}: SyncPlan,
	): Promise<SyncFetchResult> {
		const lockLease = lock.cancellableLease;
		try {
			return await this.fetchAccounts({
				connectionId: connection.id,
				bankAccounts,
				providerSessionId,
				requestedTo,
				pendingStarts,
				retryCalls,
				lockLease,
				calls: evidence.calls,
				psu,
			});
		} catch (error) {
			lockLease.assertHealthy();
			this.logger.warn(`Bank synchronization run ${run.id} failed unexpectedly: ${safeErrorStack(error)}`);
			evidence.fetchError = error;
			return {
				accounts: [],
				knownAccounts: bankAccounts,
				authoritativeAccountIds: null,
				fetchedThrough: requestedTo,
			};
		}
	}

	private async saveRun(
		{accountId, connection, lock}: PreparedSync,
		{run, evidence, syncStartedAt}: StartedRun,
		{retryCalls}: SyncPlan,
		fetchResult: SyncFetchResult,
	): Promise<SavedRun> {
		lock.cancellableLease.assertHealthy();
		const finishedAt = new Date();
		const outcome = decideSyncRunOutcome(evidence, retryCalls !== null, connection, {
			finishedAt,
			backgroundIntervalMs: this.getBackgroundIntervalMs(),
		});
		try {
			const persisted = await this.persistSync(
				connection,
				lock.lease,
				run,
				fetchResult,
				outcome,
				finishedAt,
				syncStartedAt,
			);
			return {...persisted, outcome};
		} catch (error) {
			await this.derivedDataRefresh.refresh(accountId, {kind: 'failed-sync-write'});
			throw error;
		}
	}

	private async reportRun(run: BankSyncRun, {transactionsAdded, outcome}: SavedRun): Promise<BankSyncRunResponse> {
		const completedRun = await this.bankSyncRunRepository.findOneBy({id: run.id});
		if (!completedRun) throw new BankingSyncOwnershipLostError();
		return this.toSyncRunResponse(completedRun, transactionsAdded, outcome);
	}

	private async recordFailure(
		{connection, requestSignal}: PreparedSync,
		progress: SyncProgress,
		error: unknown,
	): Promise<void> {
		if (progress.reached === 'saved') {
			this.logger.warn(
				`Bank synchronization run ${progress.run.id} could not be reported: ${safeErrorStack(error)}`,
			);
			return;
		}
		const cancelled = requestSignal?.aborted === true;
		if (!cancelled && !(error instanceof WispError)) {
			this.logger.warn(
				`Bank synchronization${progress.reached === 'started' ? ` run ${progress.run.id}` : ''} for connection ${connection.id} could not finish: ${safeErrorStack(error)}`,
			);
		}
		try {
			if (cancelled) {
				await this.markCancelledRefresh(connection, progress);
			} else {
				await this.markUnsavedRun(connection.id, progress, error);
			}
		} catch (failureError) {
			this.logger.warn(`Bank synchronization failure could not be recorded: ${safeErrorName(failureError)}`);
		}
	}

	private async resolveManualPsuContext(
		connection: BankConnection,
		psu: EnableBankingPsuContext,
		lockLease: BankingConnectionLock,
	): Promise<EnableBankingPsuContext> {
		const aspsps = await this.fetchBankList(connection.aspspCountry, lockLease);
		const aspsp = aspsps.find(
			({name, country}) => name === connection.aspspName && country === connection.aspspCountry,
		);
		if (!aspsp) throw bankUnavailable();
		const userAgent = psu.userAgent?.trim() || undefined;
		const supportedHeaders = new Map<string, string | undefined>([
			['psu-ip-address', isIP(psu.ipAddress) ? psu.ipAddress : undefined],
			['psu-user-agent', userAgent],
		]);
		if (
			!supportedHeaders.get('psu-ip-address') ||
			(aspsp.requiredPsuHeaders ?? []).some((header) => !supportedHeaders.get(header.toLowerCase()))
		) {
			throw connectionError(400, 'browser_details_needed');
		}
		return {ipAddress: psu.ipAddress, userAgent};
	}

	private async fetchBankList(country: string, lockLease: BankingConnectionLock): Promise<EnableBankingAspsp[]> {
		try {
			return await this.aspspCatalogService.getAspsps(country, lockLease.signal);
		} catch (error) {
			lockLease.assertHealthy();
			throw error;
		}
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
			throw connectionError(409, 'connection_not_authorized');
		}

		if (!connection.providerSessionId) {
			throw connectionError(409, 'bank_access_missing');
		}

		let providerSessionId: string;
		try {
			providerSessionId = this.encryptionService.decrypt(connection.providerSessionId);
		} catch (error) {
			if (error instanceof BankingEncryptionError) {
				throw connectionError(409, 'bank_access_missing');
			}
			throw connectionError(500, 'connection_unreadable');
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
			throw connectionError(409, 'bank_access_ended');
		}

		return providerSessionId;
	}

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

	private async fetchAccounts({
		connectionId,
		bankAccounts,
		providerSessionId,
		requestedTo,
		pendingStarts,
		retryCalls,
		lockLease,
		calls,
		psu,
	}: AccountFetchRequest): Promise<SyncFetchResult> {
		const accounts: AccountFetchResult[] = [];
		let authoritativeAccountIds: Set<string> | null = null;
		const stopped = () => syncRunStopped(calls);
		// apps/api/docs/bank-sync-and-alerts.md, "Background and foreground sync": banks allow few unattended calls per account per day, so a failed run is retried narrowly.
		const wanted = (kind: BankSyncRetryCall['kind'], bankAccountId: string | null) =>
			!retryCalls || retryCalls.some((call) => call.kind === kind && call.bankAccountId === bankAccountId);
		const psuArgs = psu ? [psu] : [];
		const recordFailure = (call: SyncCall & {error: unknown}) => {
			lockLease.assertHealthy();
			calls.push(call);
			const failureClass = syncCallFailureClass(call.error);
			if (failureClass === 'unexpected') {
				this.logger.warn(
					`Bank synchronization ${call.kind} request failed unexpectedly for connection ${connectionId}: ${safeErrorStack(call.error)}`,
				);
			} else if (failureClass === 'application_auth') {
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
					...psuArgs,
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
			const fetchOptions = this.getTransactionFetchOptions(
				bankAccount,
				requestedTo,
				pendingStarts.get(bankAccount.id),
			);

			if (fetchBalances) {
				try {
					balances = await this.enableBankingClient.getAccountBalances(
						bankAccount.providerAccountId,
						lockLease.signal,
						...psuArgs,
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
						...psuArgs,
					);
					lockLease.assertHealthy();
					transactions = fetched.transactions;
					transactionsSucceeded = true;
					transactionsComplete = fetched.unparseableCount === 0;
					calls.push({
						kind: 'transactions',
						bankAccountId: bankAccount.id,
						transactionsReceived: transactions.length,
						unparseableTransactions: fetched.unparseableCount,
					});
				} catch (error) {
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

		return {accounts, knownAccounts: bankAccounts, authoritativeAccountIds, fetchedThrough: requestedTo};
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
		return this.accountHistoryWriter.write(connection.accountId, {heldLeases: [lease]}, async (write) => {
			const {manager} = write;
			let transactionsAdded = 0;
			const persistedTransactionIds: string[] = [];
			const formerCounterpartIds: string[] = [];
			const connectionRepository = manager.getRepository(BankConnection);
			const runRepository = manager.getRepository(BankSyncRun);
			const bankAccountRepository = manager.getRepository(BankAccount);
			const ownershipCriteria = {
				id: connection.id,
				accountId: connection.accountId,
				syncStatus: BANK_SYNC_STATUSES.RUNNING,
				syncStartedAt,
			};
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

				if (accountResult.balancesSucceeded) {
					await this.accountHistoryWriter.recordBalances(write, {
						bankAccount: accountResult.bankAccount,
						runId: run.id,
						balances: accountResult.balances,
						observedAt,
					});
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
					failures: outcome.run.failures.length ? outcome.run.failures : null,
				},
			);

			const connectionUpdateResult = await connectionRepository.update(ownershipCriteria, outcome.connection);
			if (connectionUpdateResult.affected === 0) throw new BankingSyncOwnershipLostError();

			return {
				transactionsAdded,
				change: {
					kind: 'sync-write',
					writtenIds: [...new Set(persistedTransactionIds)],
					formerCounterpartIds: [...new Set(formerCounterpartIds)],
				},
			};
		});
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

	private async finishInterruptedRuns(connectionId: string, finishedAt: Date): Promise<void> {
		const result = await this.bankSyncRunRepository.update(
			{bankConnection: {id: connectionId}, status: BANK_SYNC_STATUSES.RUNNING},
			{
				status: BANK_SYNC_STATUSES.FAILED,
				finishedAt,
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

	private async markCancelledRefresh(connection: BankConnection, progress: UnsavedProgress): Promise<void> {
		if (progress.reached === 'prepared') return;
		const outcome = decideCancelledRunOutcome(progress.evidence, connection, {
			finishedAt: new Date(),
			backgroundIntervalMs: this.getBackgroundIntervalMs(),
		});
		if (progress.reached === 'started') {
			await this.recordUnfinishedRun(connection.id, outcome.run, progress.run.id);
		}
		await this.bankConnectionRepository.update(
			{id: connection.id, syncStatus: BANK_SYNC_STATUSES.RUNNING, syncStartedAt: progress.syncStartedAt},
			outcome.connection,
		);
	}

	private async markUnsavedRun(connectionId: string, progress: UnsavedProgress, error: unknown): Promise<void> {
		if (progress.reached === 'prepared') return;
		if (progress.reached === 'started') {
			await this.recordUnfinishedRun(connectionId, decideUnsavedRun(progress.evidence, error), progress.run.id);
		}
		const connectionCriteria = {
			id: connectionId,
			syncStatus: BANK_SYNC_STATUSES.RUNNING,
			syncStartedAt: progress.syncStartedAt,
		};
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

	private async recordUnfinishedRun(connectionId: string, run: SyncRunUpdate, runId: string): Promise<void> {
		this.logFailures(runId, connectionId, run.status, run.failures);
		await this.bankSyncRunRepository.update(
			{id: runId, status: BANK_SYNC_STATUSES.RUNNING},
			{...run, finishedAt: new Date()},
		);
	}

	private toSyncRunResponse(
		run: BankSyncRun,
		transactionsAdded: number,
		{run: {status}, rateLimit}: SyncRunOutcome,
	): BankSyncRunResponse {
		return {
			id: run.id,
			status,
			startedAt: run.startedAt.toISOString(),
			finishedAt: run.finishedAt?.toISOString() ?? null,
			requestedFrom: run.requestedFrom,
			requestedTo: run.requestedTo,
			accountsFetched: run.accountsFetched,
			balancesFetched: run.balancesFetched,
			transactionsFetched: run.transactionsFetched,
			transactionsAdded,
			rateLimitSource: rateLimit?.source ?? null,
			retryAfterSeconds: rateLimit?.retryAfterSeconds ?? null,
		};
	}
}
