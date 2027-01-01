import {Injectable} from '@nestjs/common';
import {ModuleRef} from '@nestjs/core';
import type {
	TestBankAccountInput,
	TestBankDataRequest,
	TestBankDataResponse,
	TestBankTransactionInput,
	TestMerchantInput,
} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {DataSource} from 'typeorm';

import {transactionWithDeadlockRetry} from '@core/database/transaction-with-deadlock-retry';
import {invalidRequest} from '@core/errors/wisp.error';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {endSetupWithData} from '@modules/account/first-setup';
import {BankTransactionAmountConversionService} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {PENDING_STATUS} from '@modules/banking/bank-transaction-row-rules';
import {BANK_TRANSACTION_TYPES} from '@modules/banking/bank-transaction-type';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_SYNC_STATUSES} from '@modules/banking/banking-sync.constants';
import {getMerchantKeyName} from '@modules/banking/categorization/bank-transaction-merchant-key';
import {CategoryFieldsUpdate} from '@modules/banking/categorization/category-fields';
import {BankAccountSettingsService} from '@modules/banking/connections/bank-account-settings.service';
import {DerivedDataChange, DerivedDataRefreshService} from '@modules/banking/derived-data-refresh.service';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';
import {fillMissingDates} from '@modules/banking/sync/enable-banking.client';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';
import {TagService} from '@modules/banking/tags/tag.service';
import {
	AccountHistoryWrite,
	AccountHistoryWriterService,
} from '@modules/banking/transactions/account-history-writer.service';
import {BankTransactionService} from '@modules/banking/transactions/bank-transaction.service';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';

import {BankingFixtures} from '../../../../scripts/seed-data/banking-fixtures';

type CreatedAccount = {bankAccount: BankAccount; input: TestBankAccountInput; transactionIds: string[]};

@Injectable()
export class TestDataService {
	constructor(
		private readonly moduleRef: ModuleRef,
		private readonly dataSource: DataSource,
		private readonly historyWriter: AccountHistoryWriterService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly bankTransactions: BankTransactionService,
		private readonly tags: TagService,
		private readonly accountSettings: BankAccountSettingsService,
		private readonly amountConversion: BankTransactionAmountConversionService,
	) {}

	async makeOperator(accountId: Account['id']): Promise<void> {
		await this.dataSource.getRepository(Account).update({id: accountId}, {isOperator: true});
	}

	async createBankData(ownerId: Account['id'], request: TestBankDataRequest): Promise<TestBankDataResponse> {
		refuseStatesNoFetchProduces(request);
		const fixtures = new BankingFixtures({get: (token) => this.moduleRef.get(token, {strict: false})});
		const {connection, accounts, change} = request.statementFiles
			? await this.importStatementFiles(ownerId, fixtures, request)
			: await this.syncBank(ownerId, fixtures, request);

		for (const {input, transactionIds} of accounts) {
			const rows = input.transactions ?? [];
			await this.storeCategorizationResults(
				ownerId,
				rows.map((row, index) => ({id: transactionIds[index], row})),
			);
			await this.storeMerchantIdentification(ownerId, transactionIds, rows);
		}
		await this.derivedDataRefresh.refresh(ownerId, change);
		for (const {input, transactionIds} of accounts)
			await this.restoreUnfinishedCategorization(ownerId, transactionIds, input.transactions ?? []);
		for (const created of accounts) await this.applyOwnerActions(ownerId, connection, created);
		await this.amountConversion.convertOwner(ownerId);
		await endSetupWithData(this.dataSource.manager, ownerId, new Date());

		return {
			connectionId: connection.id,
			bankAccounts: accounts.map(({bankAccount, transactionIds}) => ({id: bankAccount.id, transactionIds})),
		};
	}

	private async syncBank(ownerId: Account['id'], fixtures: BankingFixtures, request: TestBankDataRequest) {
		const syncedAt = request.syncedAt === null ? null : new Date(request.syncedAt ?? Date.now());
		const connection = await fixtures.createConnection(
			{id: ownerId},
			{
				lastSyncedAt: syncedAt,
				...definedValues({
					aspspName: request.bankName,
					aspspCountry: request.bankCountry,
					status: request.status,
					syncStatus: request.syncStatus,
					consentValidUntil: request.consentValidUntil && new Date(request.consentValidUntil),
				}),
			},
		);
		const run = await createSyncRun(fixtures, connection, syncedAt, request.accounts);
		const bankAccounts = await createProviderAccounts(fixtures, connection, request.accounts);

		const {accounts, change} = await this.historyWriter.write(
			ownerId,
			{syncedConnectionIds: [connection.id]},
			async (write) => {
				const writtenIds: string[] = [];
				const formerCounterpartIds: string[] = [];
				const created: CreatedAccount[] = [];
				for (const [index, input] of request.accounts.entries()) {
					const bankAccount = bankAccounts[index];
					const rows = input.transactions ?? [];
					const recorded = await this.historyWriter.recordBankFetch(write, {
						bankAccount,
						connection,
						transactions: rows.map((row) => fetchedTransaction(row, bankAccount.currency)),
						...fetchOf(input),
					});
					writtenIds.push(...recorded.change.writtenIds);
					formerCounterpartIds.push(...recorded.change.formerCounterpartIds);
					if (input.balance !== undefined)
						await this.historyWriter.recordBalances(write, {
							bankAccount,
							runId: run!.id,
							balances: [{balanceType: 'ITAV', amount: input.balance, currency: bankAccount.currency}],
							observedAt: syncedAt ?? new Date(),
						});
					created.push({
						bankAccount,
						input,
						transactionIds: await listedOrder(write, ownerId, recorded.change.writtenIds, rows.length),
					});
					if (input.syncCoveredFrom)
						await storeByEarlierSync(write, ownerId, recorded.change.writtenIds, input.syncCoveredFrom);
				}
				const change: DerivedDataChange = {kind: 'sync-write', writtenIds, formerCounterpartIds};
				return {accounts: created, change};
			},
		);
		return {connection, accounts, change};
	}

	private async importStatementFiles(
		ownerId: Account['id'],
		fixtures: BankingFixtures,
		request: TestBankDataRequest,
	) {
		const connection = await this.historyWriter.write(ownerId, {fileConnection: 'create'}, ({fileConnection}) =>
			Promise.resolve(fileConnection),
		);
		if (!connection)
			throw invalidRequest([{field: 'statementFiles', rule: 'The caller cannot import statement files.'}]);
		const bankAccounts = await createProviderAccounts(fixtures, connection, request.accounts);

		const {accounts, change} = await this.historyWriter.write(
			ownerId,
			{fileConnection: 'existing'},
			async (write) => {
				const writtenIds: string[] = [];
				const created: CreatedAccount[] = [];
				for (const [index, input] of request.accounts.entries()) {
					const bankAccount = bankAccounts[index];
					const rows = input.transactions ?? [];
					const statement = statementOf(input, request.syncedAt);
					if (!statement) {
						created.push({bankAccount, input, transactionIds: []});
						continue;
					}
					const importId = await recordStatementImport(write, connection, bankAccount, input, statement);
					const added = await this.historyWriter.addFileRows(
						write,
						{account: bankAccount, connection, importId},
						({insert}) =>
							insert(
								rows.map((row) => fetchedTransaction(row, bankAccount.currency)),
								{statementNumbering: null},
							),
					);
					if (added.result.length !== rows.length)
						throw invalidRequest([
							{
								field: `accounts.${index}.transactions`,
								rule: 'Statement file import left out rows on days bank sync covers.',
							},
						]);
					writtenIds.push(...added.result);
					created.push({bankAccount, input, transactionIds: added.result});
				}
				const change: DerivedDataChange = {kind: 'file-write', writtenIds};
				return {accounts: created, change};
			},
		);
		return {connection, accounts, change};
	}

	private async storeCategorizationResults(
		ownerId: Account['id'],
		rows: Array<{id: string; row: TestBankTransactionInput}>,
	): Promise<void> {
		const results = rows.map(({id, row}) => ({
			id,
			values:
				row.categorySource === 'MANUAL'
					? {}
					: definedValues({
							category: row.category,
							categoryStatus: row.categoryStatus,
							categorySource: row.categorySource,
							categorySuggestions: row.categorySuggestions,
							categoryWaitingUntil: row.categoryWaitingUntil,
						}),
		}));
		for (const {values, ids} of groupedByValues(results.filter(({values}) => Object.keys(values).length > 0))) {
			await transactionWithDeadlockRetry(this.dataSource, (manager) =>
				manager
					.createQueryBuilder()
					.update(BankTransaction)
					.set({
						...values,
						...(values.categoryStatus === 'COMPLETED'
							? {categoryAppliedInputHash: () => '"categoryInputHash"'}
							: {}),
					})
					.whereInIds(ids)
					.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
					.execute(),
			);
		}
	}

	// apps/api/docs/e2e-and-seeding.md, "Web E2E against this API": a row keeps the unfinished state its test asked for.
	private async restoreUnfinishedCategorization(
		ownerId: Account['id'],
		transactionIds: readonly string[],
		rows: readonly TestBankTransactionInput[],
	): Promise<void> {
		const requested = rows.map(({categoryStatus = 'PENDING', categoryWaitingUntil = null}, index) => ({
			id: transactionIds[index],
			values: {categoryStatus, categoryWaitingUntil},
		}));
		for (const {values, ids} of groupedByValues(requested))
			await transactionWithDeadlockRetry(this.dataSource, (manager) =>
				manager
					.createQueryBuilder()
					.update(BankTransaction)
					.set(values)
					.whereInIds(ids)
					.andWhere('"categoryStatus" = :skippedStatus', {skippedStatus: 'SKIPPED'})
					.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
					.execute(),
			);
	}

	private async storeMerchantIdentification(
		ownerId: Account['id'],
		transactionIds: readonly string[],
		rows: readonly TestBankTransactionInput[],
	): Promise<void> {
		const named = rows.flatMap(({merchant}, index) => (merchant ? [{merchant, id: transactionIds[index]}] : []));
		if (named.length === 0) return;
		const keys = new Map(
			(
				await this.dataSource
					.getRepository(BankTransaction)
					.createQueryBuilder('row')
					.select(['row.id', 'row.merchantKey'])
					.whereInIds(named.map(({id}) => id))
					.andWhere(ownedBankAccountSql(':ownerId', '"row"."bankAccountId"'), {ownerId})
					.getMany()
			).map(({id, merchantKey}) => [id, getMerchantKeyName(merchantKey)]),
		);
		for (const {merchant, id} of named) {
			const key = keys.get(id);
			if (key) await this.identifyMerchant(ownerId, key, merchant);
		}
	}

	private async identifyMerchant(ownerId: Account['id'], key: string, merchant: TestMerchantInput): Promise<void> {
		const logos = this.dataSource.getRepository(MerchantLogo);
		const domain = `${merchant.brand.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.example.test`;
		if (merchant.logo) {
			const image = Buffer.from(merchant.logo, 'base64');
			await logos.upsert(
				{
					domain,
					status: 'READY',
					image,
					version: createHash('sha256').update(image).digest('hex'),
					siteNames: [merchant.brand],
					homepageLoaded: true,
					sourceSize: 128,
					retryAfter: new Date(0),
				},
				['domain'],
			);
		}
		const logo = await logos.findOneBy({domain});
		await this.dataSource.getRepository(Merchant).upsert(
			{
				accountId: ownerId,
				key,
				status: 'IDENTIFIED',
				kind: 'BUSINESS',
				brand: merchant.brand,
				domain,
				domainConfident: true,
				logoId: logo?.id ?? null,
			},
			['accountId', 'key'],
		);
	}

	private async applyOwnerActions(
		ownerId: Account['id'],
		connection: BankConnection,
		{bankAccount, input, transactionIds}: CreatedAccount,
	): Promise<void> {
		if (input.alias !== undefined || input.hidden !== undefined || input.bankName !== undefined)
			await this.accountSettings.update(ownerId, connection.id, bankAccount.id, {
				...definedValues({alias: input.alias, isHidden: input.hidden, bankName: input.bankName}),
			});
		const tagIds = new Map((await this.tags.findAll(ownerId)).map(({id, name}) => [name, id]));
		for (const [index, row] of (input.transactions ?? []).entries()) {
			const id = transactionIds[index];
			if (row.categorySource === 'MANUAL' && row.category)
				await this.bankTransactions.updateCategory(ownerId, id, row.category);
			if (row.note !== undefined) await this.bankTransactions.updateNote(ownerId, id, row.note);
			if (row.leftOutOfTotals !== undefined)
				await this.bankTransactions.updateLeftOutOfTotals(ownerId, id, row.leftOutOfTotals);
			if (row.tags?.length) {
				for (const {name, color} of row.tags)
					if (!tagIds.has(name)) tagIds.set(name, (await this.tags.create(ownerId, {name, color})).id);
				await this.bankTransactions.updateTags(
					ownerId,
					id,
					row.tags.map(({name}) => tagIds.get(name)!),
				);
			}
		}
	}
}

function groupedByValues(
	rows: ReadonlyArray<{id: string; values: CategoryFieldsUpdate}>,
): Array<{values: CategoryFieldsUpdate; ids: string[]}> {
	const groups = new Map<string, {values: CategoryFieldsUpdate; ids: string[]}>();
	for (const {id, values} of rows) {
		const key = JSON.stringify(values);
		const group = groups.get(key) ?? {values, ids: []};
		group.ids.push(id);
		groups.set(key, group);
	}
	return [...groups.values()];
}

function createSyncRun(
	fixtures: BankingFixtures,
	connection: BankConnection,
	syncedAt: Date | null,
	accounts: readonly TestBankAccountInput[],
) {
	if (syncedAt)
		return fixtures.createSyncRun(connection, {
			startedAt: syncedAt,
			finishedAt: syncedAt,
			requestedTo: dateInAppTimeZone(syncedAt),
		});
	if (accounts.every(({balance}) => balance === undefined)) return null;
	return fixtures.createSyncRun(connection, {status: BANK_SYNC_STATUSES.FAILED, finishedAt: new Date()});
}

async function createProviderAccounts(
	fixtures: BankingFixtures,
	connection: BankConnection,
	accounts: readonly TestBankAccountInput[],
): Promise<BankAccount[]> {
	const created: BankAccount[] = [];
	for (const {name, details, currency, cashAccountType, iban, isActive} of accounts)
		created.push(
			await fixtures.createBankAccount(
				connection,
				definedValues({name, details, currency, cashAccountType, iban, isActive}),
			),
		);
	return created;
}

type Statement = {createdAt: Date; closingDay: string};

function refuseStatesNoFetchProduces({statementFiles, accounts}: TestBankDataRequest): void {
	for (const [index, account] of accounts.entries()) {
		const refuse = (field: keyof TestBankAccountInput, rule: string) =>
			invalidRequest([{field: `accounts.${index}.${field}`, rule}]);
		const refuseRow = (
			field: keyof TestBankTransactionInput,
			rule: string,
			breaks: (row: TestBankTransactionInput) => boolean | undefined,
		) => {
			const row = account.transactions?.findIndex(breaks) ?? -1;
			if (row >= 0) throw invalidRequest([{field: `accounts.${index}.transactions.${row}.${field}`, rule}]);
		};
		if ((account.syncCoveredFrom === undefined) !== (account.syncCoveredThrough === undefined))
			throw refuse(
				account.syncCoveredFrom === undefined ? 'syncCoveredFrom' : 'syncCoveredThrough',
				'Bank sync covers days from one day through another.',
			);
		refuseRow(
			'category',
			'A category the owner chose names the category.',
			({categorySource, category}) => categorySource === 'MANUAL' && !category,
		);
		if (
			account.syncCoveredThrough !== undefined &&
			account.transactionsFetchedThrough !== undefined &&
			account.syncCoveredThrough !== account.transactionsFetchedThrough
		)
			throw refuse('transactionsFetchedThrough', 'Must equal syncCoveredThrough when both are sent.');
		if (statementFiles && account.syncCoveredFrom !== undefined)
			throw refuse('syncCoveredFrom', 'Bank sync covers no days of statement-file accounts.');
		if (statementFiles) refuseRow('pending', 'Statement files hold booked rows only.', ({pending}) => pending);
		const lastDay = account.transactionsFetchedThrough;
		if (statementFiles && lastDay)
			refuseRow(
				'bookingDate',
				'A statement holds no rows after its last day.',
				({bookingDate}) => bookingDate! > lastDay,
			);
		if (!statementFiles && account.importedAt !== undefined)
			throw refuse('importedAt', 'Only statement-file accounts are imported.');
	}
}

function fetchOf({syncCoveredFrom, syncCoveredThrough, transactionsFetchedThrough}: TestBankAccountInput) {
	const fetchedThrough = syncCoveredThrough ?? transactionsFetchedThrough;
	return {
		fetchOptions: {strategy: 'default' as const, ...definedValues({dateFrom: syncCoveredFrom})},
		succeeded: fetchedThrough !== undefined,
		complete: syncCoveredThrough !== undefined,
		fetchedThrough: fetchedThrough ?? new Date().toISOString().slice(0, 10),
	};
}

function fetchedTransaction(row: TestBankTransactionInput, accountCurrency: string): EnableBankingTransaction {
	const {amount, bookingDate, transactionDate, pending, transactionType, currency} = row;
	return {
		amount: amount.replace(/^-/, ''),
		currency: currency ?? accountCurrency,
		creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
		status: pending ? PENDING_STATUS : 'BOOK',
		...fillMissingDates({
			transactionDate,
			bookingDate: bookingDate ?? undefined,
			valueDate: row.valueDate ?? bookingDate ?? undefined,
		}),
		...(transactionType === undefined || transactionType === BANK_TRANSACTION_TYPES.OTHER
			? {}
			: {bankTransactionCode: transactionType}),
		...definedValues({
			entryReference: row.entryReference,
			merchantCategoryCode: row.merchantCategoryCode,
			description: row.description,
			counterpartyName: row.counterpartyName,
			counterpartyIban: row.counterpartyIban,
			bankTransactionDescription: row.bankTransactionDescription,
			balanceAfterAmount: row.balanceAfterAmount,
			balanceAfterCurrency: row.balanceAfterCurrency,
			instructedAmount: row.instructedAmount,
			instructedCurrency: row.instructedCurrency,
			exchangeRate: row.exchangeRate,
			exchangeRateUnitCurrency: row.exchangeRateUnitCurrency,
			exchangeRateType: row.exchangeRateType,
			referenceNumber: row.referenceNumber,
			referenceNumberScheme: row.referenceNumberScheme,
		}),
	};
}

function statementOf(
	{transactions = [], balance, transactionsFetchedThrough, importedAt}: TestBankAccountInput,
	syncedAt: TestBankDataRequest['syncedAt'],
): Statement | null {
	if (!transactions.length && balance === undefined && !transactionsFetchedThrough && !importedAt) return null;
	const createdAt = new Date(importedAt ?? Date.now());
	const newestRow = transactions
		.flatMap(({bookingDate}) => (bookingDate ? [bookingDate] : []))
		.sort()
		.at(-1);
	return {
		createdAt,
		closingDay:
			transactionsFetchedThrough ?? newestRow ?? (importedAt ?? syncedAt ?? createdAt.toISOString()).slice(0, 10),
	};
}

async function recordStatementImport(
	{ownerId, manager}: AccountHistoryWrite,
	connection: BankConnection,
	bankAccount: BankAccount,
	{transactions = [], balance, transactionsFetchedThrough}: TestBankAccountInput,
	{createdAt, closingDay}: Statement,
): Promise<string> {
	const days = transactions.flatMap(({bookingDate}) => (bookingDate ? [bookingDate] : [])).sort();
	const {identifiers} = await manager.getRepository(BankImport).insert({
		accountId: ownerId,
		bankConnectionId: connection.id,
		fileHash: createHash('sha256').update(bankAccount.id).digest('hex'),
		format: 'csv',
		filesCount: 1,
		rowsParsed: transactions.length,
		rowsAdded: transactions.length,
		rowsAlreadyPresent: 0,
		dateFrom: days[0] ?? null,
		dateTo: days.at(-1) ?? null,
		bankAccountIds: [bankAccount.id],
		createdBankAccountIds: [bankAccount.id],
		closingBalances:
			balance === undefined ? [] : [{bankAccountId: bankAccount.id, date: closingDay, amount: balance}],
		accountLastDays: transactionsFetchedThrough
			? [{bankAccountId: bankAccount.id, date: transactionsFetchedThrough}]
			: [],
		createdAt,
	});
	return identifiers[0].id as string;
}

async function listedOrder(
	{manager}: AccountHistoryWrite,
	ownerId: Account['id'],
	writtenIds: readonly string[],
	expected: number,
): Promise<string[]> {
	if (writtenIds.length !== expected)
		throw invalidRequest([
			{field: 'accounts', rule: 'Bank sync stored a different number of rows than the bank sent.'},
		]);
	const rows = await manager
		.getRepository(BankTransaction)
		.createQueryBuilder('row')
		.select(['row.id'])
		.whereInIds([...writtenIds])
		.andWhere(ownedBankAccountSql(':ownerId', '"row"."bankAccountId"'), {ownerId})
		.orderBy('row.createdAt', 'DESC')
		.getMany();
	return rows.map(({id}) => id);
}

// apps/api/docs/e2e-and-seeding.md, "Web E2E against this API": rows booked before the covered days came with an earlier sync, on the day they were booked.
async function storeByEarlierSync(
	{manager}: AccountHistoryWrite,
	ownerId: Account['id'],
	writtenIds: readonly string[],
	syncCoveredFrom: string,
): Promise<void> {
	await manager
		.createQueryBuilder()
		.update(BankTransaction)
		.set({createdAt: () => `"createdAt" - (now()::date - "bookingDate") * interval '1 day'`})
		.whereInIds([...writtenIds])
		.andWhere('"bookingDate" < :syncCoveredFrom', {syncCoveredFrom})
		.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
		.execute();
}

function definedValues<T extends Record<string, unknown>>(values: T): {[K in keyof T]?: Exclude<T[K], undefined>} {
	return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as {
		[K in keyof T]?: Exclude<T[K], undefined>;
	};
}
