import {INestApplication, Logger} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {BANK_CONNECTION_ERROR_MESSAGES, INVALID_REQUEST_CODE} from '@wisp/contracts';
import type {
	BankImportNeverSentRow,
	BankImportSummary,
	DataCoverage,
	TagWithCount,
	TestBankAccountInput,
} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import type {BankIdentity} from '@modules/banking/bank-identity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankAccountKeptApart} from '@modules/banking/connections/bank-account-kept-apart.entity';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {
	debit,
	importStatement,
	joinCandidates,
	purchase,
	requestJoin,
	rowsOf,
	saveNeverSentRow,
} from '../../utils/account-join';
import {listedImport} from '../../utils/bank-import-data';
import {undoPath} from '../../utils/correction-undo-utils';
import {importFile} from '../../utils/import-utils';
import {createOwner, storeBankData} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {onSyncLeaseRequest} from '../../utils/sync-lease';

enableFileImportE2e();

const REVOLUT = {bankName: 'Revolut', bankCountry: 'LT'};
const REVOLUT_HEADER = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

describe('Joining imported accounts into synced ones', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let connections: Repository<BankConnection>;
	let bankAccounts: Repository<BankAccount>;
	let transactions: Repository<BankTransaction>;
	let imports: Repository<BankImport>;
	let keptApart: Repository<BankAccountKeptApart>;

	beforeAll(() => {
		app = getApp();
		connections = app.get(getRepositoryToken(BankConnection));
		bankAccounts = app.get(getRepositoryToken(BankAccount));
		transactions = app.get(getRepositoryToken(BankTransaction));
		imports = app.get(getRepositoryToken(BankImport));
		keptApart = app.get(getRepositoryToken(BankAccountKeptApart));
	});

	afterEach(() => jest.restoreAllMocks());

	function revolutStatement(rows: ReadonlyArray<readonly [day: string, amount: string]>): Buffer {
		let cents = 100_000;
		const lines = rows.map(([day, amount], index) => {
			cents += Math.round(Number(amount) * 100);
			return `Card Payment,Current,${day} 10:00:00,${day} 12:00:00,Example Shop ${index + 1},${amount},0,EUR,COMPLETED,${(cents / 100).toFixed(2)}`;
		});
		return Buffer.from([REVOLUT_HEADER, ...lines, ''].join('\r\n'));
	}

	it('offers an imported account with the IBAN and currency of a newly synced one, joins it with the bank’s rows winning, the owner’s edits kept, also when a change to a bank’s row from before is undone, and nothing asked about look-alikes on days sync covers, keeps their shared import with the account left behind, and never offers a pair kept apart again', async () => {
		const owner = await createOwner();
		const {agent} = owner;
		const {
			importId: statementId,
			accountIds: [importedId, leftId],
		} = await importStatement(agent, [
			{
				iban: EXAMPLE_IBAN,
				entries: [
					debit('10.00', '2026-02-10', 'Example Bakery', 'R-A'),
					debit('7.00', '2026-03-05', 'Example Kiosk', 'R-E'),
					debit('7.00', '2026-03-05', 'Example Kiosk', 'R-F'),
					debit('20.00', '2026-03-15', 'Example Market', 'R-B'),
					debit('30.00', '2026-03-20', 'Example Cafe', 'R-C'),
				],
			},
			{
				iban: OTHER_EXAMPLE_IBAN,
				entries: [debit('15.00', '2026-03-12', 'Example Books', 'R-D')],
				closing: '85.00',
				closingDate: '2026-03-12',
			},
		]);
		const revolutImport = (await importFile(agent, revolutStatement([['2026-03-05', '-5.00']])))
			.body as BankImportSummary;
		const revolutImportedId = revolutImport.accounts[0].id;
		await saveNeverSentRow(statementId, importedId, '2026-02-20', '-12.00');
		await saveNeverSentRow(statementId, leftId, '2026-03-13', '-16.00');
		const market = await transactions.findOneByOrFail({
			bankAccountId: importedId,
			bookingDate: '2026-03-15',
		});
		await agent.patch(`/bank-transactions/${market.id}/category`).send({category: 'GROCERIES'}).expect(200);
		await agent.patch(`/bank-transactions/${market.id}/note`).send({note: 'Weekly shop'}).expect(200);
		const tag = (await agent.post('/tags').send({name: 'Household'}).expect(201)).body as TagWithCount;
		await agent
			.put(`/bank-transactions/${market.id}/tags`)
			.send({tagIds: [tag.id]})
			.expect(200);

		const bank = await storeBankData(agent, {
			accounts: [
				{
					iban: EXAMPLE_IBAN,
					syncCoveredFrom: '2026-03-01',
					syncCoveredThrough: '2026-04-30',
					transactions: [
						purchase('2026-03-15', '-20.00', 'Example Market'),
						purchase('2026-03-25', '-40.00', 'Example Rent'),
						purchase('2026-03-05', '-7.00', 'Example Kiosk'),
					],
				},
			],
		});
		const synced = bank.bankAccounts[0];
		const [bankMarketId, bankRentId] = synced.transactionIds;
		const {body: taggedBefore} = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: [bankMarketId, bankRentId], tagId: tag.id})
			.expect(200);
		const revolut = await storeBankData(agent, {...REVOLUT, accounts: [{}]});
		const revolutSynced = revolut.bankAccounts[0];
		const other = await createOwner();

		const offered = await joinCandidates(agent);
		expect(offered).toEqual(
			expect.arrayContaining([
				{
					importedAccountId: importedId,
					syncedAccountId: synced.id,
					syncedConnectionId: bank.connectionId,
					match: 'iban',
					importedTransactionCount: 5,
					importedFrom: '2026-02-10',
					importedThrough: '2026-03-20',
				},
				{
					importedAccountId: revolutImportedId,
					syncedAccountId: revolutSynced.id,
					syncedConnectionId: revolut.connectionId,
					match: 'bank',
					importedTransactionCount: 1,
					importedFrom: '2026-03-05',
					importedThrough: '2026-03-05',
				},
			]),
		);
		expect(offered).toHaveLength(2);
		expect(await joinCandidates(other.agent)).toEqual([]);
		expect(await rowsOf(importedId)).toHaveLength(5);
		expect(await joinCandidates(agent)).toHaveLength(2);

		await requestJoin(agent, {
			join: [{importedAccountId: importedId, syncedAccountId: synced.id}],
			keepApart: [{importedAccountId: revolutImportedId, syncedAccountId: revolutSynced.id}],
		}).expect(204);

		expect(await bankAccounts.findOneBy({id: importedId})).toBeNull();
		const joinedRows = await rowsOf(synced.id);
		const kioskDay = joinedRows.filter(({bookingDate}) => bookingDate === '2026-03-05');
		const joined = joinedRows.filter(({bookingDate}) => bookingDate !== '2026-03-05');
		expect(joined.map(({bookingDate, amount, importId}) => [bookingDate, amount, importId])).toEqual([
			['2026-02-10', '-10.00000000', statementId],
			['2026-03-15', '-20.00000000', null],
			['2026-03-25', '-40.00000000', null],
		]);
		expect(
			kioskDay.map(({amount, importId}) => `${amount} ${importId === statementId ? 'imported' : 'bank'}`).sort(),
		).toEqual(['-7.00000000 bank', '-7.00000000 imported', '-7.00000000 imported']);
		expect((await agent.get(`/bank-imports/${statementId}/doubtful-rows`).expect(200)).body).toEqual([]);
		expect(joined[1]).toMatchObject({id: bankMarketId, category: 'GROCERIES', note: 'Weekly shop'});
		expect(joined[1].categorySource).toBe('MANUAL');
		expect(joined[2]).toMatchObject({id: bankRentId, note: null});
		await agent.post(undoPath(taggedBefore.undoId)).expect(200, {restored: 1, skipped: 1});
		const tagged = (await agent.get(`/bank-transactions/${bankMarketId}`).expect(200)).body as {
			tags: Array<{id: string}>;
		};
		expect(tagged.tags.map(({id}) => id)).toEqual([tag.id]);
		const removed = (await agent.get(`/bank-imports/${statementId}/never-sent-rows`).expect(200))
			.body as BankImportNeverSentRow[];
		expect(removed.map(({kind, bankAccountId, row}) => [kind, bankAccountId, row.amount])).toEqual([
			['not_in_bank', synced.id, '-12.00'],
			['not_in_bank', leftId, '-16.00'],
			['removed_by_sync', synced.id, '-30.00'],
		]);
		const statement = await listedImport(agent, statementId);
		expect(statement).toMatchObject({rowsDoubtful: 0, rowsNotInBank: 2, rowsRemovedBySync: 1});
		expect(statement.accounts.map(({id}) => id)).toEqual(expect.arrayContaining([synced.id, leftId]));
		const files = await connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		expect(await imports.findOneByOrFail({id: statementId})).toMatchObject({bankConnectionId: files.id});

		expect(await rowsOf(revolutImportedId)).toHaveLength(1);
		expect(await rowsOf(revolutSynced.id)).toHaveLength(0);
		expect(await joinCandidates(agent)).toEqual([]);

		await agent.delete(`/bank-connections/${bank.connectionId}`).send({confirmation: 'DELETE'}).expect(204);
		expect(await imports.findOneByOrFail({id: statementId})).toMatchObject({bankConnectionId: files.id});
		expect((await rowsOf(leftId)).map(({importId}) => importId)).toEqual([statementId]);
		const account = (
			(await agent.get('/bank-connections').expect(200)).body as Array<{
				bankAccounts: Array<{id: string; currentBalanceAmount: string | null; balanceSource: string | null}>;
			}>
		)
			.flatMap(({bankAccounts}) => bankAccounts)
			.find(({id}) => id === leftId);
		expect(account).toMatchObject({currentBalanceAmount: '85.00000000', balanceSource: 'file'});
		const coverage = (await agent.get('/bank-connections/coverage').query({asOf: '2026-03-31'}).expect(200))
			.body as DataCoverage;
		expect(coverage.accounts.find(({bankAccountId}) => bankAccountId === leftId)).toMatchObject({
			coveredThrough: '2026-03-12',
		});
	});

	it('offers an imported account without an IBAN each synced account of its bank, currency and type that no IBAN match holds, keeps them all apart, or joins it into one, moving every row while sync covers none of its days', async () => {
		async function importRevolut() {
			const {id, agent} = await createOwner();
			const statement = revolutStatement([
				['2026-03-05', '-5.00'],
				['2026-03-05', '-5.00'],
				['2026-03-06', '-7.00'],
			]);
			const imported = (await importFile(agent, statement)).body as BankImportSummary;
			return {id, agent, importId: imported.id, importedId: imported.accounts[0].id};
		}
		async function syncRevolut(agent: TestAgent, current: TestBankAccountInput = {}) {
			const {connectionId, bankAccounts: synced} = await storeBankData(agent, {
				...REVOLUT,
				accounts: [
					{name: 'Current', cashAccountType: 'CACC', ...current},
					{name: 'Savings', cashAccountType: 'SVGS'},
				],
			});
			return {connectionId, currentId: synced[0].id, savingsId: synced[1].id};
		}
		const {agent, importId, importedId} = await importRevolut();
		const {connectionId, currentId, savingsId} = await syncRevolut(agent, {
			transactions: [purchase('2026-03-28', '-5.00', 'Example Shop')],
		});
		const toCurrent = {importedAccountId: importedId, syncedAccountId: currentId};
		const toSavings = {importedAccountId: importedId, syncedAccountId: savingsId};
		const offered = await joinCandidates(agent);
		expect(offered).toEqual(
			expect.arrayContaining([
				expect.objectContaining({...toCurrent, match: 'bank'}),
				expect.objectContaining({...toSavings, match: 'bank'}),
			]),
		);
		expect(offered).toHaveLength(2);

		const typed = await createOwner({
			bankData: [
				{statementFiles: true, accounts: [{bankName: REVOLUT.bankName, cashAccountType: 'SVGS'}]},
				{
					...REVOLUT,
					accounts: [{cashAccountType: 'CACC'}, {cashAccountType: 'SVGS'}, {cashAccountType: 'CARD'}],
				},
			],
		});
		const [typedFiles, typedRevolut] = typed.bankData;
		expect(await joinCandidates(typed.agent)).toEqual([
			expect.objectContaining({
				importedAccountId: typedFiles.bankAccounts[0].id,
				syncedAccountId: typedRevolut.bankAccounts[1].id,
				match: 'bank',
			}),
		]);

		const matched = await importRevolut();
		const {
			accountIds: [matchedImportedId],
		} = await importStatement(matched.agent, [
			{iban: EXAMPLE_IBAN, entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')]},
		]);
		const matchedRevolut = await syncRevolut(matched.agent, {iban: EXAMPLE_IBAN});
		const byIban = {importedAccountId: matchedImportedId, syncedAccountId: matchedRevolut.currentId};
		const fromRevolut = {importedAccountId: matched.importedId};
		const matchedOffer = await joinCandidates(matched.agent);
		expect(matchedOffer).toEqual(
			expect.arrayContaining([
				expect.objectContaining({...byIban, match: 'iban'}),
				expect.objectContaining({...fromRevolut, syncedAccountId: matchedRevolut.savingsId, match: 'bank'}),
			]),
		);
		expect(matchedOffer).toHaveLength(2);
		await requestJoin(matched.agent, {keepApart: [byIban]}).expect(204);
		expect(await joinCandidates(matched.agent)).toEqual(
			expect.arrayContaining([
				expect.objectContaining({...fromRevolut, syncedAccountId: matchedRevolut.currentId, match: 'bank'}),
			]),
		);

		const apart = await importRevolut();
		const apartRevolut = await syncRevolut(apart.agent);
		await requestJoin(apart.agent, {
			keepApart: [
				{importedAccountId: apart.importedId, syncedAccountId: apartRevolut.currentId},
				{importedAccountId: apart.importedId, syncedAccountId: apartRevolut.savingsId},
			],
		}).expect(204);
		expect(await joinCandidates(apart.agent)).toEqual([]);
		expect(await rowsOf(apart.importedId)).toHaveLength(3);
		expect(await keptApart.countBy({importedBankAccountId: apart.importedId})).toBe(2);

		await requestJoin(agent, {join: [toCurrent, toSavings]}).expect(400);
		expect(await rowsOf(importedId)).toHaveLength(3);

		await requestJoin(agent, {join: [toCurrent], keepApart: [toSavings]}).expect(204);

		expect(await bankAccounts.findOneBy({id: importedId})).toBeNull();
		const joined = await rowsOf(currentId);
		expect(joined.map(({bookingDate, amount}) => [bookingDate, amount])).toEqual([
			['2026-03-05', '-5.00000000'],
			['2026-03-05', '-5.00000000'],
			['2026-03-06', '-7.00000000'],
			['2026-03-28', '-5.00000000'],
		]);
		expect(new Set(joined.map(({stableIdentityKey}) => stableIdentityKey)).size).toBe(4);
		expect(await rowsOf(savingsId)).toEqual([]);
		expect(await imports.findOneByOrFail({id: importId})).toMatchObject({
			bankAccountIds: [currentId],
			bankConnectionId: connectionId,
		});
		expect(await keptApart.countBy({importedBankAccountId: importedId})).toBe(0);
		expect(await joinCandidates(agent)).toEqual([]);
	});

	it('offers an account saved under the name a renamed bank gives itself the synced account of that name', async () => {
		const bankName = 'Erste Bank Polska';
		const {agent, bankData} = await createOwner({
			bankData: [
				{statementFiles: true, accounts: [{bankName, cashAccountType: 'CACC'}]},
				{bankName, bankCountry: 'PL', accounts: [{cashAccountType: 'CACC'}]},
			],
		});
		const [importedAccountId, syncedAccountId] = bankData.map(({bankAccounts: [{id}]}) => id);
		await bankAccounts.update(importedAccountId, {bankIdentity: 'name:erste bank polska' as BankIdentity});

		expect(await joinCandidates(agent)).toEqual([
			expect.objectContaining({importedAccountId, syncedAccountId, match: 'bank'}),
		]);
	});

	it('keeps the joins before a pair a concurrent change made unavailable, refuses with 409 even when the refresh after them fails, and stores no pair kept apart', async () => {
		const {agent} = await createOwner();
		const revolutImported = (await importFile(agent, revolutStatement([['2026-03-05', '-5.00']])))
			.body as BankImportSummary;
		const {
			accountIds: [exampleId, otherId],
		} = await importStatement(agent, [
			{iban: EXAMPLE_IBAN, entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')]},
			{iban: OTHER_EXAMPLE_IBAN, entries: [debit('20.00', '2026-02-11', 'Example Market', 'R-B')]},
		]);
		const revolutSynced = (await storeBankData(agent, {...REVOLUT, accounts: [{}]})).bankAccounts[0];
		const bank = await storeBankData(agent, {accounts: [{iban: EXAMPLE_IBAN}, {iban: OTHER_EXAMPLE_IBAN}]});
		const [exampleSynced, otherSynced] = bank.bankAccounts;
		const first = {importedAccountId: revolutImported.accounts[0].id, syncedAccountId: revolutSynced.id};
		const second = {importedAccountId: exampleId, syncedAccountId: exampleSynced.id};
		const third = {importedAccountId: otherId, syncedAccountId: otherSynced.id};
		expect(await joinCandidates(agent)).toHaveLength(3);
		const dataSource = app.get(DataSource);
		const transaction = dataSource.transaction.bind(dataSource) as typeof dataSource.transaction;
		const warn = jest.spyOn(Logger.prototype, 'warn');
		onSyncLeaseRequest(bank.connectionId, async () => {
			await requestJoin(agent, {keepApart: [second]}).expect(204);
			jest.spyOn(dataSource, 'transaction')
				.mockImplementationOnce(transaction)
				.mockRejectedValue(new Error('Database is down'));
		});

		const refused = await requestJoin(agent, {join: [first, second], keepApart: [third]}).expect(409);
		jest.mocked(dataSource.transaction).mockRestore();

		expect(refused.body).toEqual(refusal(409, 'join_unavailable'));
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('Own-transfer recompute failed'));
		expect(await bankAccounts.findOneBy({id: first.importedAccountId})).toBeNull();
		expect(await rowsOf(revolutSynced.id)).toHaveLength(1);
		expect(await rowsOf(exampleId)).toHaveLength(1);
		expect(await keptApart.countBy({importedBankAccountId: otherId})).toBe(0);
		expect(await joinCandidates(agent)).toEqual([expect.objectContaining(third)]);
	});

	it('refuses a pair that is not offered, or an account that is not the owner’s, and changes nothing', async () => {
		const {agent} = await createOwner();
		const imported = (await importFile(agent, revolutStatement([['2026-03-05', '-5.00']])))
			.body as BankImportSummary;
		const importedId = imported.accounts[0].id;
		const bank = await storeBankData(agent, {accounts: [{}]});
		const revolut = await storeBankData(agent, {...REVOLUT, accounts: [{}]});
		const theirs = await createOwner({bankData: [{accounts: [{}]}]});
		const [otherBankId, syncedId, theirsId] = [bank, revolut, theirs.bankData[0]].map(
			({bankAccounts: [{id}]}) => id,
		);
		const join = (pairs: Parameters<typeof requestJoin>[1]) => requestJoin(agent, pairs);

		const notOffered = await join({
			join: [{importedAccountId: importedId, syncedAccountId: otherBankId}],
		}).expect(409);
		expect(notOffered.body).toEqual({
			statusCode: 409,
			code: 'join_unavailable',
			message: BANK_CONNECTION_ERROR_MESSAGES.join_unavailable,
		});
		await join({keepApart: [{importedAccountId: importedId, syncedAccountId: otherBankId}]}).expect(
			409,
			refusal(409, 'join_unavailable'),
		);
		await join({join: [{importedAccountId: importedId, syncedAccountId: theirsId}]}).expect(
			404,
			refusal(404, 'bank_account_not_found'),
		);
		await join({join: [{importedAccountId: syncedId, syncedAccountId: importedId}]}).expect(
			409,
			refusal(409, 'join_unavailable'),
		);

		expect(await rowsOf(importedId)).toHaveLength(1);
		expect(await joinCandidates(agent)).toEqual([
			expect.objectContaining({importedAccountId: importedId, syncedAccountId: syncedId, match: 'bank'}),
		]);
	});

	const PAIR = {importedAccountId: randomUUID(), syncedAccountId: randomUUID()};
	it.each([
		[
			'joins an imported account twice',
			{join: [PAIR, {...PAIR, syncedAccountId: randomUUID()}], keepApart: []},
			'join',
			'Each imported account can be joined into one account only.',
		],
		[
			'both joins a pair and keeps it apart',
			{join: [PAIR], keepApart: [PAIR]},
			'keepApart',
			"A pair can't be both joined and kept apart.",
		],
	])('refuses a request that %s', async (_, body, field, rule) => {
		const {agent} = await createOwner();

		const refused = await agent.post('/bank-connections/join').send(body).expect(400);

		expect(refused.body).toMatchObject({code: INVALID_REQUEST_CODE, fields: [{field, rule}]});
	});
});
