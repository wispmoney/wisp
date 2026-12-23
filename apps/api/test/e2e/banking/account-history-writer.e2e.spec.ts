import {INestApplication} from '@nestjs/common';
import {DataSource} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {
	AccountHistoryWrite,
	AccountHistoryWriterService,
} from '@modules/banking/transactions/account-history-writer.service';
import {BankTransactionInput} from '@modules/banking/transactions/bank-transaction-persistence.service';

import {getApp} from '../../setup/e2e.setup';
import {saveImportRecord, storedBankAccount} from '../../utils/account-history';
import {connectBank, mockBankProvider, synchronizeDue} from '../../utils/bank-provider';
import {bookedPayment} from '../../utils/bank-sync-utils';
import {fetchedTransactions} from '../../utils/banking-utils';
import {deadlockOnce} from '../../utils/deadlock';
import {createOwner} from '../../utils/owner';
import {holdSyncLease, syncLeaseRequested} from '../../utils/sync-lease';
import {lockWaits, rowLock, waitFor} from '../../utils/wait-utils';

const row = (entryReference: string, amount: string): BankTransactionInput => ({
	entryReference,
	amount,
	currency: 'EUR',
	creditDebitIndicator: 'DBIT',
	status: 'BOOK',
	bookingDate: '2026-04-15',
	valueDate: '2026-04-15',
	description: 'Example Shop',
});

describe('AccountHistoryWriterService', () => {
	let app: INestApplication;
	let dataSource: DataSource;
	let writer: AccountHistoryWriterService;

	beforeAll(() => {
		app = getApp();
		dataSource = app.get(DataSource);
		writer = app.get(AccountHistoryWriterService);
	});

	afterEach(() => jest.restoreAllMocks());

	const waitForLockWaits = (expected: number) =>
		waitFor(
			() => lockWaits(dataSource),
			(waiting) => waiting === expected,
		);
	const storedRow = (bankAccountId: string, entryReference: string) =>
		dataSource.getRepository(BankTransaction).findOneByOrFail({bankAccountId, entryReference});
	const referencesOf = async (bankAccountId: string) =>
		(await dataSource.getRepository(BankTransaction).findBy({bankAccountId})).map(
			({entryReference}) => entryReference,
		);

	async function writeRow(write: AccountHistoryWrite, bankAccountId: string, ref: string, amount = '55.00') {
		const bankAccount = await storedBankAccount(bankAccountId);
		return writer.recordBankFetch(write, {
			bankAccount,
			connection: bankAccount.bankConnection,
			transactions: [row(ref, amount)],
			fetchOptions: {strategy: 'default', dateFrom: '2026-04-01'},
			succeeded: false,
			complete: false,
			fetchedThrough: '2026-04-15',
		});
	}

	async function createSyncedOwner() {
		const {bankData, ...owner} = await createOwner({bankData: [{accounts: [{}]}]});
		return {...owner, connectionId: bankData[0].connectionId, bankAccountId: bankData[0].bankAccounts[0].id};
	}

	async function writeDuringReportingCurrencyChange<T>(
		{id, agent}: Pick<Awaited<ReturnType<typeof createSyncedOwner>>, 'id' | 'agent'>,
		write: () => Promise<T>,
	): Promise<T> {
		let change!: Promise<unknown>;
		let writing!: Promise<T>;
		await dataSource.transaction(async (manager) => {
			await manager.getRepository(Account).findOneOrFail({where: {id}, lock: {mode: 'pessimistic_write'}});
			change = agent
				.put('/reporting-currency')
				.send({currency: 'GBP'})
				.expect(200)
				.then(() => undefined);
			await waitForLockWaits(1);
			writing = write();
			await waitForLockWaits(2);
		});
		await change;
		return writing;
	}

	it('waits for a reporting-currency change under way, then stores no amount in the old currency', async () => {
		const owner = await createSyncedOwner();
		const {bankAccountId, connectionId} = owner;
		await writer.write(owner.id, {syncedConnectionIds: [connectionId]}, (write) =>
			writeRow(write, bankAccountId, 'BEFORE'),
		);
		expect(await storedRow(bankAccountId, 'BEFORE')).toMatchObject({amountInBaseCurrency: '-55.00'});

		await writeDuringReportingCurrencyChange(owner, () =>
			writer.write(owner.id, {syncedConnectionIds: [connectionId]}, (write) =>
				writeRow(write, bankAccountId, 'DURING', '12.50'),
			),
		);

		expect(await storedRow(bankAccountId, 'DURING')).toMatchObject({
			amountInBaseCurrency: null,
			baseAmountMethod: null,
		});
	});

	it('lets a reporting-currency change commit while a write waits for a sync lease, then stores no amount in the old currency', async () => {
		const {id, agent, bankAccountId, connectionId} = await createSyncedOwner();
		const releaseSync = await holdSyncLease(connectionId);
		const writeAsks = syncLeaseRequested(connectionId);
		let writeSettled = false;
		const write = writer
			.write(id, {syncedConnectionIds: [connectionId]}, (write) =>
				writeRow(write, bankAccountId, 'AFTER', '12.50'),
			)
			.finally(() => (writeSettled = true));
		try {
			await writeAsks;
			await agent.put('/reporting-currency').send({currency: 'GBP'}).expect(200);
			expect(writeSettled).toBe(false);
		} finally {
			await releaseSync();
		}
		await write;

		expect(await storedRow(bankAccountId, 'AFTER')).toMatchObject({
			amountInBaseCurrency: null,
			baseAmountMethod: null,
		});
	});

	it('commits two writes that name the same connections in different orders', async () => {
		const {id, bankData} = await createOwner({
			bankData: [{accounts: [{}]}, {bankName: 'Example Bank', accounts: [{}]}],
		});
		const [first, second] = bankData.map(({connectionId}) => connectionId);
		const [firstAccount, secondAccount] = bankData.map(({bankAccounts}) => bankAccounts[0].id);

		await Promise.all([
			writer.write(id, {syncedConnectionIds: [first, second], fileConnection: 'create'}, (write) =>
				writeRow(write, firstAccount, 'FIRST'),
			),
			writer.write(id, {syncedConnectionIds: [second, first], fileConnection: 'create'}, (write) =>
				writeRow(write, secondAccount, 'SECOND'),
			),
		]);

		expect(await referencesOf(firstAccount)).toEqual(['FIRST']);
		expect(await referencesOf(secondAccount)).toEqual(['SECOND']);
	}, 30_000);

	it('commits a sync that Postgres cancelled once for a deadlock, counting each added row once', async () => {
		const provider = await mockBankProvider();
		const {connection} = await connectBank(provider, {accounts: [{}, {}]});
		const [first, second] = await dataSource
			.getRepository(BankAccount)
			.find({where: {bankConnection: {id: connection.id}}, order: {createdAt: 'ASC', id: 'ASC'}});
		const day = addDays(dateInAppTimeZone(new Date()), -2);
		const pay = (reference: string) => bookedPayment(reference, '10.00', day, `Example ${reference}`);
		const bankAnswers = new Map([[second.providerAccountId, [pay('KNOWN')]]]);
		provider.getAccountTransactions.mockImplementation(async (id) =>
			fetchedTransactions(bankAnswers.get(id) ?? []),
		);
		await synchronizeDue(connection.id);
		const known = await dataSource.getRepository(BankTransaction).findOneByOrFail({bankAccountId: second.id});

		bankAnswers.set(first.providerAccountId, [pay('NEW')]);
		const sync = await deadlockOnce(
			{held: rowLock('bank_transactions', known.id), wanted: rowLock('bank_connections', connection.id)},
			() => synchronizeDue(connection.id),
		);

		expect(sync).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 1});
		expect(await dataSource.getRepository(BankTransaction).countBy({bankAccountId: first.id})).toBe(1);
	});

	it('commits a write holding the imported-files connection and a removal that keeps the bank accounts', async () => {
		const {id, agent, bankData} = await createOwner({
			bankData: [{accounts: [{}]}, {statementFiles: true, accounts: [{}]}],
		});
		const [{connectionId, bankAccounts}, files] = bankData;

		let fileLocked!: () => void;
		const holdsFileConnection = new Promise<void>((resolve) => (fileLocked = resolve));
		const write = writer.write(id, {fileConnection: 'existing'}, async ({manager, fileConnection}) => {
			expect(fileConnection).toMatchObject({id: files.connectionId});
			fileLocked();
			await waitForLockWaits(1);
			await manager.getRepository(BankConnection).findOneOrFail({
				where: {id: connectionId},
				lock: {mode: 'pessimistic_write'},
			});
		});
		await holdsFileConnection;
		const removal = agent.delete(`/bank-connections/${connectionId}`).send({keepAccounts: true}).expect(204);
		await Promise.all([write, removal]);

		expect(await storedBankAccount(bankAccounts[0].id)).toMatchObject({bankConnection: {id: files.connectionId}});
	});

	it("commits an owner's first write creating the imported-files connection and a removal that keeps the bank accounts", async () => {
		const {id, agent, connectionId, bankAccountId} = await createSyncedOwner();
		let removal!: Promise<unknown>;
		let write!: Promise<BankConnection | null>;
		await dataSource.transaction(async (manager) => {
			await manager
				.getRepository(BankConnection)
				.findOneOrFail({where: {id: connectionId}, lock: {mode: 'pessimistic_write'}});
			removal = agent
				.delete(`/bank-connections/${connectionId}`)
				.send({keepAccounts: true})
				.expect(204)
				.then(() => undefined);
			await waitForLockWaits(1);
			write = writer.write(id, {fileConnection: 'create'}, async ({fileConnection}) => fileConnection);
			await waitForLockWaits(2);
		});
		const [fileConnection] = await Promise.all([write, removal]);

		const fileConnections = await dataSource
			.getRepository(BankConnection)
			.findBy({accountId: id, provider: BANK_CONNECTION_PROVIDERS.FILE});
		expect(fileConnections.map((connection) => connection.id)).toEqual([fileConnection?.id]);
		expect(await storedBankAccount(bankAccountId)).toMatchObject({bankConnection: {id: fileConnection?.id}});
	});

	describe('adding file rows to an account', () => {
		const today = dateInAppTimeZone(new Date());
		const day = (daysAgo: number) => addDays(today, -daysAgo);
		const fileRow = (entryReference: string, amount: string, onDay: string): BankTransactionInput => ({
			...row(entryReference, amount),
			bookingDate: onDay,
			valueDate: onDay,
		});

		it("gives a synced account's final days, which end before its oldest pending row, stores the rows of other days as the import's, a row in the reporting currency with its own amount, and returns them as a file write", async () => {
			const {id, bankData} = await createOwner({
				bankData: [
					{
						accounts: [
							{
								syncCoveredFrom: day(60),
								syncCoveredThrough: day(5),
								balance: '250.00',
								transactions: [
									{amount: '-4.00', bookingDate: null, transactionDate: day(20), pending: true},
								],
							},
						],
					},
				],
			});
			const account = await storedBankAccount(bankData[0].bankAccounts[0].id);
			const connection = account.bankConnection;
			const record = await saveImportRecord(id, connection.id, account.id);

			const added = await writer.write(id, {syncedConnectionIds: [connection.id]}, (write) =>
				writer.addFileRows(write, {account, connection, importId: record.id}, async ({finalDays, insert}) => ({
					finalDays,
					ids: await insert(
						[
							fileRow('FILE-1', '5.00', day(10)),
							fileRow('FINAL', '7.00', day(30)),
							{...fileRow('FILE-2', '6.00', day(10)), currency: 'USD'},
						],
						{statementNumbering: 'camt053'},
					),
				})),
			);

			expect(added.result.finalDays).toEqual({from: day(52), through: day(21)});
			expect(added.result.ids).toHaveLength(2);
			expect(added.change).toEqual({kind: 'file-write', writtenIds: added.result.ids});
			expect(added.balance).toBeNull();
			expect(
				await dataSource
					.getRepository(BankTransaction)
					.find({where: {importId: record.id}, order: {entryReference: 'ASC'}}),
			).toEqual([
				expect.objectContaining({
					id: added.result.ids[0],
					entryReference: 'FILE-1',
					statementNumbering: 'camt053',
					amountInBaseCurrency: '-5.00',
					baseAmountMethod: 'SAME',
				}),
				expect.objectContaining({
					id: added.result.ids[1],
					entryReference: 'FILE-2',
					statementNumbering: 'camt053',
					amountInBaseCurrency: null,
					baseAmountMethod: null,
				}),
			]);
			expect(await storedBankAccount(account.id)).toMatchObject({
				currentBalanceAmount: '250.00000000',
			});
		});

		it('adds rows to an imported-files account once a reporting-currency change under way commits, leaving their amounts to the conversion', async () => {
			const owner = await createOwner({bankData: [{statementFiles: true, accounts: [{}]}]});
			const account = await storedBankAccount(owner.bankData[0].bankAccounts[0].id);
			const connection = account.bankConnection;
			const record = await saveImportRecord(owner.id, connection.id, account.id);

			const added = await writeDuringReportingCurrencyChange(owner, () =>
				writer.write(owner.id, {fileConnection: 'existing'}, (write) =>
					writer.addFileRows(write, {account, connection, importId: record.id}, ({insert}) =>
						insert([fileRow('FILE-1', '5.00', day(3))], {statementNumbering: null}),
					),
				),
			);

			expect(await storedRow(account.id, 'FILE-1')).toMatchObject({
				id: added.result[0],
				importId: record.id,
				amountInBaseCurrency: null,
				baseAmountMethod: null,
			});
		});

		it("refuses rows for another owner's account and writes nothing", async () => {
			const owner = await createSyncedOwner();
			const other = await createOwner();
			const account = await storedBankAccount(owner.bankAccountId);
			const connection = account.bankConnection;
			const record = await saveImportRecord(owner.id, connection.id, account.id);

			await expect(
				writer.write(other.id, {}, (write) =>
					writer.addFileRows(write, {account, connection, importId: record.id}, ({insert}) =>
						insert([fileRow('FILE-1', '5.00', day(3))], {statementNumbering: null}),
					),
				),
			).rejects.toMatchObject({status: 404, code: 'bank_account_not_found'});

			expect(await referencesOf(account.id)).toEqual([]);
		});

		it("refuses rows of another owner's import and writes nothing", async () => {
			const owner = await createSyncedOwner();
			const other = await createSyncedOwner();
			const othersRecord = await saveImportRecord(other.id, other.connectionId, other.bankAccountId);
			const account = await storedBankAccount(owner.bankAccountId);
			const connection = account.bankConnection;

			await expect(
				writer.write(owner.id, {}, (write) =>
					writer.addFileRows(write, {account, connection, importId: othersRecord.id}, ({insert}) =>
						insert([fileRow('FILE-1', '5.00', day(3))], {statementNumbering: null}),
					),
				),
			).rejects.toMatchObject({status: 404, code: 'import_not_found'});

			expect(await referencesOf(account.id)).toEqual([]);
		});

		it("moves the balance of an account its bank's removal kept with the rows added to it, and gives it no final days", async () => {
			const {id, agent, bankData} = await createOwner({
				bankData: [
					{
						syncedAt: `${day(10)}T12:00:00.000Z`,
						accounts: [{syncCoveredFrom: day(60), syncCoveredThrough: day(5), balance: '100.00'}],
					},
				],
			});
			await agent.delete(`/bank-connections/${bankData[0].connectionId}`).send({keepAccounts: true}).expect(204);
			const kept = await storedBankAccount(bankData[0].bankAccounts[0].id);
			expect(kept).toMatchObject({
				syncCoveredFrom: day(60),
				statedBalanceAmount: '100.00000000',
				statedBalanceDate: day(10),
			});
			const record = await saveImportRecord(id, kept.bankConnection.id, kept.id);

			const added = await writer.write(id, {fileConnection: 'existing'}, (write) =>
				writer.addFileRows(
					write,
					{account: kept, connection: kept.bankConnection, importId: record.id},
					async ({finalDays, insert}) => ({
						finalDays,
						ids: await insert([fileRow('FILE-1', '5.00', day(3))], {statementNumbering: null}),
					}),
				),
			);

			expect(added.result.finalDays).toBeNull();
			expect(added.change).toEqual({kind: 'file-write', writtenIds: added.result.ids});
			expect(Number(added.balance?.currentBalanceAmount)).toBe(95);
			expect(await storedRow(kept.id, 'FILE-1')).toMatchObject({
				id: added.result.ids[0],
				importId: record.id,
				amountInBaseCurrency: '-5.00',
				baseAmountMethod: 'SAME',
			});
			const stored = await storedBankAccount(kept.id);
			expect(Number(stored.currentBalanceAmount)).toBe(95);
			expect(stored.balanceUpdatedAt).toEqual(new Date(`${day(3)}T00:00:00.000Z`));
		});
	});
});
