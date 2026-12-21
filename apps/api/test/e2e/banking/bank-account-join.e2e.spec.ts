import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {BANK_CONNECTION_ERROR_MESSAGES, INVALID_REQUEST_CODE} from '@wisp/contracts';
import type {
	BankAccountJoinCandidate,
	BankConnection as BankConnectionResponse,
	BankImportList,
	BankImportNeverSentRow,
	BankImportSummary,
	DataCoverage,
	TagWithCount,
} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In, Repository} from 'typeorm';

import {Clock} from '@core/time/clock';
import {AccountDeletionService} from '@modules/account/account-deletion.service';
import {Account} from '@modules/account/account.entity';
import {JOIN_REPEATED, KEEP_APART_JOINED} from '@modules/banking/api/constants/banking-messages.constants';
import {BankAccountKeptApart} from '@modules/banking/bank-account-kept-apart.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import type {EnableBankingTransaction} from '@modules/banking/enable-banking.types';
import {BankAccountJoinUndoService} from '@modules/banking/join-undo/bank-account-join-undo.service';
import {AccountHistoryWriterService} from '@modules/banking/services/account-history-writer.service';
import {DerivedDataRefreshService} from '@modules/banking/services/derived-data-refresh.service';
import {BankImportDoubtfulRow} from '@modules/file-import/bank-import-doubtful-row.entity';
import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {type CamtEntry, EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {refusal} from '../../utils/refusal';

enableFileImportE2e();

const ORIGIN = 'http://localhost:5173';
const CANDIDATES = '/bank-connections/join-candidates';
const JOIN = '/bank-connections/join';
const undoPath = (undoId: string) => `/bank-connections/join/undo/${undoId}`;
const JOINED_ROWS: Record<string, string> = {
	bank_connections: 't."accountId" = $1',
	bank_accounts: 't."bankConnectionId" IN (SELECT id FROM bank_connections WHERE "accountId" = $1)',
	bank_transactions: `t."bankAccountId" IN (SELECT a.id FROM bank_accounts a
		JOIN bank_connections c ON c.id = a."bankConnectionId" WHERE c."accountId" = $1)`,
	bank_transaction_tags: 't."tagId" IN (SELECT id FROM tags WHERE "accountId" = $1)',
	bank_imports: 't."accountId" = $1',
	bank_import_doubtful_rows: 't."importId" IN (SELECT id FROM bank_imports WHERE "accountId" = $1)',
	bank_account_kept_apart: 't."accountId" = $1',
	recurring_series_hides: 't."accountId" = $1',
	correction_undo_rows: 't."undoId" IN (SELECT id FROM correction_undos WHERE "accountId" = $1)',
};
const REVOLUT_HEADER = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

describe('Joining imported accounts into synced ones', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let fixtures: BankingFixtures;
	let accounts: Repository<Account>;
	let imports: Repository<BankImport>;
	let doubtfulRows: Repository<BankImportDoubtfulRow>;
	let keptApart: Repository<BankAccountKeptApart>;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		accounts = app.get(getRepositoryToken(Account));
		imports = app.get(getRepositoryToken(BankImport));
		doubtfulRows = app.get(getRepositoryToken(BankImportDoubtfulRow));
		keptApart = app.get(getRepositoryToken(BankAccountKeptApart));
	});

	async function createOwner(): Promise<{owner: Account; agent: TestAgent}> {
		const fresh = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await accounts.update({id: fresh.id}, {baseCurrency: 'EUR', baseCurrencyState: 'CONFIRMED'});
		return {owner: await accounts.findOneByOrFail({id: fresh.id}), agent: fresh.agent};
	}

	function drop(agent: TestAgent, file: Buffer) {
		return agent.post('/bank-imports').set('Origin', ORIGIN).attach('files', file, 'upload-0.bin').expect(201);
	}

	function debit(amount: string, bookingDate: string, info: string, reference: string): CamtEntry {
		return {amount, indicator: 'DBIT', bookingDate, info, reference};
	}

	function revolutStatement(rows: ReadonlyArray<readonly [day: string, amount: string]>): Buffer {
		let cents = 100_000;
		const lines = rows.map(([day, amount], index) => {
			cents += Math.round(Number(amount) * 100);
			return `Card Payment,Current,${day} 10:00:00,${day} 12:00:00,Example Shop ${index + 1},${amount},0,EUR,COMPLETED,${(cents / 100).toFixed(2)}`;
		});
		return Buffer.from([REVOLUT_HEADER, ...lines, ''].join('\r\n'));
	}

	async function candidatesOf(agent: TestAgent) {
		return (await agent.get(CANDIDATES).expect(200)).body as BankAccountJoinCandidate[];
	}

	function keepNeverSent(importId: string, bankAccountId: string, bookingDate: string, amount: string) {
		return doubtfulRows.save({
			importId,
			bankAccountId,
			kind: 'not_in_bank',
			candidateTransactionIds: [],
			row: {
				bookingDate,
				valueDate: bookingDate,
				transactionDate: null,
				amount,
				creditDebitIndicator: 'DBIT',
				currency: 'EUR',
				balanceAfter: null,
				bankReference: null,
				counterpartyName: 'Example Shop',
				counterpartyIban: null,
				remittanceInformation: null,
				description: null,
				bankTransactionCode: null,
				bankTransactionSubCode: null,
				referenceNumber: null,
			},
		});
	}

	const rowsOf = (bankAccountId: string) =>
		fixtures.transactions.find({where: {bankAccountId}, order: {bookingDate: 'ASC'}});

	it('offers an imported account with the IBAN and currency of a newly synced one, joins it with the bank’s rows winning, the owner’s edits kept and nothing asked about look-alikes on days sync covers, keeps their shared import with the account left behind, and never offers a pair kept apart again', async () => {
		const {owner, agent} = await createOwner();
		const statement = (
			await drop(
				agent,
				Buffer.from(
					camt053([
						{
							iban: EXAMPLE_IBAN,
							sequence: '1',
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
							sequence: '1',
							entries: [debit('15.00', '2026-03-12', 'Example Books', 'R-D')],
							closing: '85.00',
							closingDate: '2026-03-12',
						},
					]),
				),
			)
		).body as BankImportSummary;
		const statementAccounts = await fixtures.bankAccounts.findBy({id: In(statement.accounts.map(({id}) => id))});
		const importedId = statementAccounts.find(({iban}) => iban === EXAMPLE_IBAN)!.id;
		const leftId = statementAccounts.find(({iban}) => iban === OTHER_EXAMPLE_IBAN)!.id;
		const revolutImport = (await drop(agent, revolutStatement([['2026-03-05', '-5.00']])))
			.body as BankImportSummary;
		const revolutImportedId = revolutImport.accounts[0].id;
		await keepNeverSent(statement.id, importedId, '2026-02-20', '-12.00');
		await keepNeverSent(statement.id, leftId, '2026-03-13', '-16.00');
		const market = await fixtures.transactions.findOneByOrFail({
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

		const bank = await fixtures.createConnection(owner, {nextSyncAt: new Date('2030-01-01T00:00:00.000Z')});
		const synced = await fixtures.createBankAccount(bank, {
			iban: EXAMPLE_IBAN,
			syncCoveredFrom: '2026-03-01',
			syncCoveredThrough: '2026-04-30',
			transactionsFetchedThrough: '2026-04-30',
		});
		const [bankMarket, bankRent] = await fixtures.createTransactions(synced, [
			bookedRow('2026-03-15', '-20.00', {description: 'Example Market', counterpartyName: 'Example Market'}),
			bookedRow('2026-03-25', '-40.00', {description: 'Example Rent', counterpartyName: 'Example Rent'}),
			bookedRow('2026-03-05', '-7.00', {description: 'Example Kiosk', counterpartyName: 'Example Kiosk'}),
		]);
		const revolut = await fixtures.createConnection(owner, {aspspName: 'Revolut', aspspCountry: 'LT'});
		const revolutSynced = await fixtures.createBankAccount(revolut, {currency: 'EUR'});
		const other = await createOwner();

		const offered = await candidatesOf(agent);
		expect(offered).toEqual(
			expect.arrayContaining([
				{
					importedAccountId: importedId,
					syncedAccountId: synced.id,
					syncedConnectionId: bank.id,
					match: 'iban',
					importedTransactionCount: 5,
					importedFrom: '2026-02-10',
					importedThrough: '2026-03-20',
				},
				{
					importedAccountId: revolutImportedId,
					syncedAccountId: revolutSynced.id,
					syncedConnectionId: revolut.id,
					match: 'bank',
					importedTransactionCount: 1,
					importedFrom: '2026-03-05',
					importedThrough: '2026-03-05',
				},
			]),
		);
		expect(offered).toHaveLength(2);
		expect(await candidatesOf(other.agent)).toEqual([]);
		expect(await rowsOf(importedId)).toHaveLength(5);
		expect(await candidatesOf(agent)).toHaveLength(2);

		await agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({
				join: [{importedAccountId: importedId, syncedAccountId: synced.id}],
				keepApart: [{importedAccountId: revolutImportedId, syncedAccountId: revolutSynced.id}],
			})
			.expect(204);

		expect(await fixtures.bankAccounts.findOneBy({id: importedId})).toBeNull();
		const joinedRows = await rowsOf(synced.id);
		const kioskDay = joinedRows.filter(({bookingDate}) => bookingDate === '2026-03-05');
		const joined = joinedRows.filter(({bookingDate}) => bookingDate !== '2026-03-05');
		expect(joined.map(({bookingDate, amount, importId}) => [bookingDate, amount, importId])).toEqual([
			['2026-02-10', '-10.00000000', statement.id],
			['2026-03-15', '-20.00000000', null],
			['2026-03-25', '-40.00000000', null],
		]);
		expect(
			kioskDay.map(({amount, importId}) => `${amount} ${importId === statement.id ? 'imported' : 'bank'}`).sort(),
		).toEqual(['-7.00000000 bank', '-7.00000000 imported', '-7.00000000 imported']);
		expect((await agent.get(`/bank-imports/${statement.id}/doubtful-rows`).expect(200)).body).toEqual([]);
		expect(joined[1]).toMatchObject({id: bankMarket.id, category: 'GROCERIES', note: 'Weekly shop'});
		expect(joined[1].categorySource).toBe('MANUAL');
		expect(joined[2]).toMatchObject({id: bankRent.id, note: null});
		const tagged = (await agent.get(`/bank-transactions/${bankMarket.id}`).expect(200)).body as {
			tags: Array<{id: string}>;
		};
		expect(tagged.tags.map(({id}) => id)).toEqual([tag.id]);
		const removed = (await agent.get(`/bank-imports/${statement.id}/never-sent-rows`).expect(200))
			.body as BankImportNeverSentRow[];
		expect(removed.map(({kind, bankAccountId, row}) => [kind, bankAccountId, row.amount])).toEqual([
			['not_in_bank', synced.id, '-12.00'],
			['not_in_bank', leftId, '-16.00'],
			['removed_by_sync', synced.id, '-30.00'],
		]);
		const listed = ((await agent.get('/bank-imports').expect(200)).body as BankImportList).imports;
		expect(listed.find(({id}) => id === statement.id)!.accounts.map(({id}) => id)).toEqual(
			expect.arrayContaining([synced.id, leftId]),
		);
		const files = await fixtures.connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		expect(await imports.findOneByOrFail({id: statement.id})).toMatchObject({bankConnectionId: files.id});

		expect(await rowsOf(revolutImportedId)).toHaveLength(1);
		expect(await rowsOf(revolutSynced.id)).toHaveLength(0);
		expect(await candidatesOf(agent)).toEqual([]);

		await agent
			.delete(`/bank-connections/${bank.id}`)
			.set('Origin', ORIGIN)
			.send({confirmation: 'DELETE'})
			.expect(204);
		expect(await imports.findOneByOrFail({id: statement.id})).toMatchObject({bankConnectionId: files.id});
		expect((await rowsOf(leftId)).map(({importId}) => importId)).toEqual([statement.id]);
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
		async function revolutOwner(more: Array<{name: string; cashAccountType: string}> = []) {
			const {owner, agent} = await createOwner();
			const imported = (
				await drop(
					agent,
					revolutStatement([
						['2026-03-05', '-5.00'],
						['2026-03-05', '-5.00'],
						['2026-03-06', '-7.00'],
					]),
				)
			).body as BankImportSummary;
			const revolut = await fixtures.createConnection(owner, {aspspName: 'Revolut', aspspCountry: 'LT'});
			const [current, savings] = await fixtures.createBankAccounts(revolut, [
				{currency: 'EUR', name: 'Current', cashAccountType: 'CACC'},
				{currency: 'EUR', name: 'Savings', cashAccountType: 'SVGS'},
				...more.map((account) => ({currency: 'EUR', ...account})),
			]);
			return {owner, agent, imported, importedId: imported.accounts[0].id, revolut, current, savings};
		}
		const apart = await revolutOwner();
		const {agent, imported, importedId, revolut, current: synced, savings} = await revolutOwner();
		await fixtures.createTransactions(synced, [bookedRow('2026-03-28', '-5.00')]);
		const toCurrent = {importedAccountId: importedId, syncedAccountId: synced.id};
		const toSavings = {importedAccountId: importedId, syncedAccountId: savings.id};
		const offered = await candidatesOf(agent);
		expect(offered).toEqual(
			expect.arrayContaining([
				expect.objectContaining({...toCurrent, match: 'bank'}),
				expect.objectContaining({...toSavings, match: 'bank'}),
			]),
		);
		expect(offered).toHaveLength(2);

		const typed = await revolutOwner([{name: 'Card', cashAccountType: 'CARD'}]);
		await fixtures.bankAccounts.update({id: typed.importedId}, {cashAccountType: 'SVGS'});
		expect(await candidatesOf(typed.agent)).toEqual([
			expect.objectContaining({
				importedAccountId: typed.importedId,
				syncedAccountId: typed.savings.id,
				match: 'bank',
			}),
		]);

		const matched = await revolutOwner();
		const statement = (
			await drop(
				matched.agent,
				Buffer.from(
					camt053([
						{
							iban: EXAMPLE_IBAN,
							sequence: '1',
							entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')],
						},
					]),
				),
			)
		).body as BankImportSummary;
		await fixtures.bankAccounts.update({id: matched.current.id}, {iban: EXAMPLE_IBAN});
		const byIban = {importedAccountId: statement.accounts[0].id, syncedAccountId: matched.current.id};
		const fromRevolut = {importedAccountId: matched.importedId};
		const matchedOffer = await candidatesOf(matched.agent);
		expect(matchedOffer).toEqual(
			expect.arrayContaining([
				expect.objectContaining({...byIban, match: 'iban'}),
				expect.objectContaining({...fromRevolut, syncedAccountId: matched.savings.id, match: 'bank'}),
			]),
		);
		expect(matchedOffer).toHaveLength(2);
		await matched.agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({join: [], keepApart: [byIban]})
			.expect(204);
		expect(await candidatesOf(matched.agent)).toEqual(
			expect.arrayContaining([
				expect.objectContaining({...fromRevolut, syncedAccountId: matched.current.id, match: 'bank'}),
			]),
		);

		await apart.agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({
				join: [],
				keepApart: [
					{importedAccountId: apart.importedId, syncedAccountId: apart.current.id},
					{importedAccountId: apart.importedId, syncedAccountId: apart.savings.id},
				],
			})
			.expect(204);
		expect(
			(await keptApart.find({where: {accountId: apart.owner.id}})).map(
				({importedBankAccountId, syncedBankAccountId}) => [importedBankAccountId, syncedBankAccountId],
			),
		).toEqual(
			expect.arrayContaining([
				[apart.importedId, apart.current.id],
				[apart.importedId, apart.savings.id],
			]),
		);
		expect(await candidatesOf(apart.agent)).toEqual([]);
		expect(await rowsOf(apart.importedId)).toHaveLength(3);

		await agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({join: [toCurrent, toSavings], keepApart: []})
			.expect(400);
		expect(await rowsOf(importedId)).toHaveLength(3);

		await agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({join: [toCurrent], keepApart: [toSavings]})
			.expect(204);

		expect(await fixtures.bankAccounts.findOneBy({id: importedId})).toBeNull();
		const joined = await rowsOf(synced.id);
		expect(joined.map(({bookingDate, amount}) => [bookingDate, amount])).toEqual([
			['2026-03-05', '-5.00000000'],
			['2026-03-05', '-5.00000000'],
			['2026-03-06', '-7.00000000'],
			['2026-03-28', '-5.00000000'],
		]);
		expect(new Set(joined.map(({stableIdentityKey}) => stableIdentityKey)).size).toBe(4);
		expect(await rowsOf(savings.id)).toEqual([]);
		expect(await imports.findOneByOrFail({id: imported.id})).toMatchObject({
			bankAccountIds: [synced.id],
			bankConnectionId: revolut.id,
		});
		expect(await keptApart.countBy({importedBankAccountId: importedId})).toBe(0);
		expect(await candidatesOf(agent)).toEqual([]);
	});

	it('keeps the joins before a pair a concurrent change made unavailable, refuses with 409 even when the refresh after them fails, and stores no pair kept apart', async () => {
		const {owner, agent} = await createOwner();
		const revolutImported = (await drop(agent, revolutStatement([['2026-03-05', '-5.00']])))
			.body as BankImportSummary;
		const statements = (
			await drop(
				agent,
				Buffer.from(
					camt053([
						{
							iban: EXAMPLE_IBAN,
							sequence: '1',
							entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')],
						},
						{
							iban: OTHER_EXAMPLE_IBAN,
							sequence: '1',
							entries: [debit('20.00', '2026-02-11', 'Example Market', 'R-B')],
						},
					]),
				),
			)
		).body as BankImportSummary;
		const byIban = await fixtures.bankAccounts.findBy({id: In(statements.accounts.map(({id}) => id))});
		const exampleId = byIban.find(({iban}) => iban === EXAMPLE_IBAN)!.id;
		const otherId = byIban.find(({iban}) => iban === OTHER_EXAMPLE_IBAN)!.id;
		const revolut = await fixtures.createConnection(owner, {aspspName: 'Revolut', aspspCountry: 'LT'});
		const revolutSynced = await fixtures.createBankAccount(revolut, {currency: 'EUR'});
		const bank = await fixtures.createConnection(owner);
		const [exampleSynced, otherSynced] = await fixtures.createBankAccounts(bank, [
			{iban: EXAMPLE_IBAN},
			{iban: OTHER_EXAMPLE_IBAN},
		]);
		const first = {importedAccountId: revolutImported.accounts[0].id, syncedAccountId: revolutSynced.id};
		const second = {importedAccountId: exampleId, syncedAccountId: exampleSynced.id};
		const third = {importedAccountId: otherId, syncedAccountId: otherSynced.id};
		expect(await candidatesOf(agent)).toHaveLength(3);
		const writer = app.get(AccountHistoryWriterService);
		const write = writer.write.bind(writer);
		let writes = 0;
		const spy = jest.spyOn(writer, 'write').mockImplementation(async (...args) => {
			writes += 1;
			if (writes === 2) {
				await keptApart.insert({
					accountId: owner.id,
					importedBankAccountId: second.importedAccountId,
					syncedBankAccountId: second.syncedAccountId,
				});
			}
			return write(...args);
		});
		const refresh = jest
			.spyOn(app.get(DerivedDataRefreshService), 'refresh')
			.mockRejectedValue(new Error('refresh failed'));

		try {
			const refused = await agent
				.post(JOIN)
				.set('Origin', ORIGIN)
				.send({join: [first, second], keepApart: [third]})
				.expect(409);
			expect(refused.body).toMatchObject({
				message: 'These accounts can no longer be joined. Reload and try again.',
			});
			expect(refresh).toHaveBeenCalledWith(owner.id, {kind: 'removal'});
		} finally {
			spy.mockRestore();
			refresh.mockRestore();
		}

		expect(await fixtures.bankAccounts.findOneBy({id: first.importedAccountId})).toBeNull();
		expect(await rowsOf(revolutSynced.id)).toHaveLength(1);
		expect(await rowsOf(exampleId)).toHaveLength(1);
		expect(await keptApart.countBy({importedBankAccountId: otherId})).toBe(0);
		expect(await candidatesOf(agent)).toEqual([expect.objectContaining(third)]);
	});

	it('refuses a pair that is not offered, or an account that is not the owner’s, and changes nothing', async () => {
		const {owner, agent} = await createOwner();
		const imported = (await drop(agent, revolutStatement([['2026-03-05', '-5.00']]))).body as BankImportSummary;
		const importedId = imported.accounts[0].id;
		const bank = await fixtures.createConnection(owner);
		const otherBank = await fixtures.createBankAccount(bank, {currency: 'EUR'});
		const revolut = await fixtures.createConnection(owner, {aspspName: 'Revolut', aspspCountry: 'LT'});
		const synced = await fixtures.createBankAccount(revolut, {currency: 'EUR'});
		const other = await createOwner();
		const theirs = await fixtures.createBankAccount(await fixtures.createConnection(other.owner, {}), {
			currency: 'EUR',
		});
		const join = (pairs: object) => agent.post(JOIN).set('Origin', ORIGIN).send(pairs);

		const notOffered = await join({
			join: [{importedAccountId: importedId, syncedAccountId: otherBank.id}],
			keepApart: [],
		}).expect(409);
		expect(notOffered.body).toEqual({
			statusCode: 409,
			code: 'join_unavailable',
			message: BANK_CONNECTION_ERROR_MESSAGES.join_unavailable,
		});
		await join({join: [], keepApart: [{importedAccountId: importedId, syncedAccountId: otherBank.id}]}).expect(
			409,
			refusal(409, 'join_unavailable'),
		);
		await join({join: [{importedAccountId: importedId, syncedAccountId: theirs.id}], keepApart: []}).expect(
			404,
			refusal(404, 'bank_account_not_found'),
		);
		await join({join: [{importedAccountId: synced.id, syncedAccountId: importedId}], keepApart: []}).expect(
			409,
			refusal(409, 'join_unavailable'),
		);

		expect(await rowsOf(importedId)).toHaveLength(1);
		expect(await candidatesOf(agent)).toEqual([
			expect.objectContaining({importedAccountId: importedId, syncedAccountId: synced.id, match: 'bank'}),
		]);
	});

	const PAIR = {importedAccountId: randomUUID(), syncedAccountId: randomUUID()};
	it.each([
		[
			'joins an imported account twice',
			{join: [PAIR, {...PAIR, syncedAccountId: randomUUID()}], keepApart: []},
			'join',
			JOIN_REPEATED,
		],
		['both joins a pair and keeps it apart', {join: [PAIR], keepApart: [PAIR]}, 'keepApart', KEEP_APART_JOINED],
	])('refuses a request that %s', async (_, body, field, rule) => {
		const {agent} = await createOwner();

		const refused = await agent.post(JOIN).set('Origin', ORIGIN).send(body).expect(400);

		expect(refused.body).toMatchObject({code: INVALID_REQUEST_CODE, fields: [{field, rule}]});
	});

	async function stateOf(ownerId: Account['id']): Promise<Record<string, Array<Record<string, unknown>>>> {
		const state: Record<string, Array<Record<string, unknown>>> = {};
		for (const [table, owned] of Object.entries(JOINED_ROWS)) {
			const rows = await app
				.get(DataSource)
				.query<Array<{row: Record<string, unknown>}>>(
					`SELECT to_jsonb(t) AS row FROM "${table}" t WHERE ${owned} ORDER BY to_jsonb(t)::text`,
					[ownerId],
				);
			state[table] = rows.map(({row}) => row);
		}
		return state;
	}

	async function accountOf(agent: TestAgent, bankAccountId: string) {
		const connections = (await agent.get('/bank-connections').expect(200)).body as BankConnectionResponse[];
		return connections.flatMap(({bankAccounts}) => bankAccounts).find(({id}) => id === bankAccountId)!;
	}

	async function syncBank(
		owner: Account,
		bank: BankConnection,
		bankAccountId: string,
		transactions: EnableBankingTransaction[],
	) {
		const writer = app.get(AccountHistoryWriterService);
		const bankAccount = await fixtures.bankAccounts.findOneByOrFail({id: bankAccountId});
		await writer.write(owner.id, {syncedConnectionIds: [bank.id]}, (write) =>
			writer.recordBankFetch(write, {
				bankAccount,
				connection: bank,
				transactions,
				fetchOptions: {strategy: 'default', dateFrom: '2026-04-20'},
				succeeded: true,
				complete: false,
				fetchedThrough: '2026-05-01',
			}),
		);
	}

	async function joinedOwner() {
		const {owner, agent} = await createOwner();
		const statement = (
			await drop(
				agent,
				Buffer.from(
					camt053([
						{
							iban: EXAMPLE_IBAN,
							sequence: '1',
							entries: [
								debit('10.00', '2026-02-10', 'Example Bakery', 'R-A'),
								debit('20.00', '2026-03-15', 'Example Market', 'R-B'),
								debit('30.00', '2026-03-20', 'Example Cafe', 'R-C'),
							],
						},
						{
							iban: OTHER_EXAMPLE_IBAN,
							sequence: '1',
							entries: [debit('15.00', '2026-03-12', 'Example Books', 'R-D')],
						},
					]),
				),
			)
		).body as BankImportSummary;
		const statementAccounts = await fixtures.bankAccounts.findBy({id: In(statement.accounts.map(({id}) => id))});
		const importedId = statementAccounts.find(({iban}) => iban === EXAMPLE_IBAN)!.id;
		await keepNeverSent(
			statement.id,
			statementAccounts.find(({iban}) => iban === OTHER_EXAMPLE_IBAN)!.id,
			'2026-03-13',
			'-16.00',
		);
		const bakery = await fixtures.transactions.findOneByOrFail({
			bankAccountId: importedId,
			bookingDate: '2026-02-10',
		});
		const market = await fixtures.transactions.findOneByOrFail({
			bankAccountId: importedId,
			bookingDate: '2026-03-15',
		});
		const cafe = await fixtures.transactions.findOneByOrFail({
			bankAccountId: importedId,
			bookingDate: '2026-03-20',
		});
		await agent.patch(`/bank-transactions/${market.id}/category`).send({category: 'GROCERIES'}).expect(200);
		await agent.patch(`/bank-transactions/${market.id}/note`).send({note: 'Weekly shop'}).expect(200);
		const tag = (await agent.post('/tags').send({name: 'Household'}).expect(201)).body as TagWithCount;
		for (const {id} of [bakery, market])
			await agent
				.put(`/bank-transactions/${id}/tags`)
				.send({tagIds: [tag.id]})
				.expect(200);
		await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({transactionIds: [cafe.id], leftOutOfTotals: true})
			.expect(200);
		await app
			.get(DataSource)
			.query(
				`INSERT INTO "recurring_series_hides" ("accountId", "seriesKey", "transactionIds") VALUES ($1, 'example-series', $2)`,
				[owner.id, [bakery.id, market.id]],
			);
		const files = await fixtures.connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		await agent
			.patch(`/bank-connections/${files.id}/accounts/${importedId}`)
			.send({alias: 'Example joint account'})
			.expect(200);

		const bank = await fixtures.createConnection(owner, {nextSyncAt: new Date('2030-01-01T00:00:00.000Z')});
		const synced = await fixtures.createBankAccount(bank, {
			iban: EXAMPLE_IBAN,
			syncCoveredFrom: '2026-03-01',
			syncCoveredThrough: '2026-04-30',
			transactionsFetchedThrough: '2026-04-30',
		});
		const [, rent] = await fixtures.createTransactions(synced, [
			bookedRow('2026-03-15', '-20.00', {description: 'Example Market', counterpartyName: 'Example Market'}),
			bookedRow('2026-03-25', '-40.00', {description: 'Example Rent', counterpartyName: 'Example Rent'}),
		]);
		const otherBank = await fixtures.createBankAccount(await fixtures.createConnection(owner), {currency: 'EUR'});
		const [elsewhere] = await fixtures.createTransactions(otherBank, [
			bookedRow('2026-03-18', '-30.00', {description: 'Example Garden', counterpartyName: 'Example Garden'}),
		]);
		await agent
			.put(`/bank-transactions/${elsewhere.id}/tags`)
			.send({tagIds: [tag.id]})
			.expect(200);
		await keptApart.insert({
			accountId: owner.id,
			importedBankAccountId: importedId,
			syncedBankAccountId: otherBank.id,
		});
		const beforeJoin = await stateOf(owner.id);
		await agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({join: [{importedAccountId: importedId, syncedAccountId: synced.id}], keepApart: []})
			.expect(204);
		const {joinUndo} = await accountOf(agent, synced.id);
		return {owner, agent, importedId, bakery, rent, tag, bank, synced, beforeJoin, joinUndo: joinUndo!};
	}

	async function keptOf(undoId: string) {
		const [found] = await app.get(DataSource).query<Array<{rows: number; before: unknown}>>(
			`SELECT undo."before", (
				SELECT COUNT(*)::int FROM "bank_account_join_undo_rows" kept WHERE kept."undoId" = undo."id"
			) AS "rows" FROM "bank_account_join_undos" undo WHERE undo."id" = $1`,
			[undoId],
		);
		return found;
	}

	it('undoes a join within the hour, after a sync that changed nothing: the imported account, its import and every transaction with the owner’s edits come back as they were, the bank’s account keeps only its own, the pair is not offered again, and undoing again changes nothing', async () => {
		const {owner, agent, importedId, bank, synced, beforeJoin, joinUndo} = await joinedOwner();
		expect(beforeJoin.bank_account_kept_apart).toHaveLength(1);
		expect(beforeJoin.correction_undo_rows).toHaveLength(1);
		expect(beforeJoin.bank_imports).toHaveLength(1);
		expect(joinUndo).toEqual({
			undoId: expect.any(String),
			importedAccountId: importedId,
			undoableUntil: expect.any(String),
		});
		expect(Date.parse(joinUndo.undoableUntil) - Date.now()).toBeGreaterThan(59 * 60_000);
		expect(Date.parse(joinUndo.undoableUntil) - Date.now()).toBeLessThanOrEqual(60 * 60_000);
		expect(await fixtures.bankAccounts.findOneBy({id: importedId})).toBeNull();
		await syncBank(owner, bank, synced.id, []);

		await agent.post(undoPath(joinUndo.undoId)).set('Origin', ORIGIN).expect(204);

		const undone = await stateOf(owner.id);
		const withoutSync = (rows: Array<Record<string, unknown>>) =>
			rows.map(({updatedAt, transactionsFetchedThrough, ...row}) =>
				row.id === synced.id ? row : {...row, updatedAt, transactionsFetchedThrough},
			);
		const keptApartByUndo = (pair: Record<string, unknown>) => pair.syncedBankAccountId === synced.id;
		expect({
			...undone,
			bank_accounts: withoutSync(undone.bank_accounts),
			bank_account_kept_apart: undone.bank_account_kept_apart.filter((pair) => !keptApartByUndo(pair)),
		}).toEqual({...beforeJoin, bank_accounts: withoutSync(beforeJoin.bank_accounts)});
		expect(undone.bank_account_kept_apart.filter(keptApartByUndo)).toEqual([
			expect.objectContaining({importedBankAccountId: importedId, syncedBankAccountId: synced.id}),
		]);
		expect(await candidatesOf(agent)).toEqual([]);
		expect((await accountOf(agent, synced.id)).joinUndo).toBeNull();
		expect(await accountOf(agent, importedId)).toMatchObject({alias: 'Example joint account', joinUndo: null});

		await agent.post(undoPath(joinUndo.undoId)).set('Origin', ORIGIN).expect(204);
		expect(await stateOf(owner.id)).toEqual(undone);
	});

	it('undoes a join after its imported-files connection was removed, filing the account and its import under a new one', async () => {
		const {owner, agent} = await createOwner();
		const statement = (
			await drop(
				agent,
				Buffer.from(
					camt053([
						{
							iban: EXAMPLE_IBAN,
							sequence: '1',
							entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')],
						},
					]),
				),
			)
		).body as BankImportSummary;
		const importedId = statement.accounts[0].id;
		const removedFiles = await fixtures.connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		const bank = await fixtures.createConnection(owner);
		const synced = await fixtures.createBankAccount(bank, {iban: EXAMPLE_IBAN});
		await agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({join: [{importedAccountId: importedId, syncedAccountId: synced.id}], keepApart: []})
			.expect(204);
		expect(await imports.findOneByOrFail({id: statement.id})).toMatchObject({bankConnectionId: bank.id});
		await agent
			.delete(`/bank-connections/${removedFiles.id}`)
			.set('Origin', ORIGIN)
			.send({confirmation: 'DELETE'})
			.expect(204);
		const {joinUndo} = await accountOf(agent, synced.id);

		await agent.post(undoPath(joinUndo!.undoId)).set('Origin', ORIGIN).expect(204);

		const files = await fixtures.connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		expect(files.id).not.toBe(removedFiles.id);
		expect(
			await fixtures.bankAccounts.findOneOrFail({where: {id: importedId}, relations: {bankConnection: true}}),
		).toMatchObject({bankConnection: {id: files.id}});
		expect(await imports.findOneByOrFail({id: statement.id})).toMatchObject({
			bankConnectionId: files.id,
			bankAccountIds: [importedId],
		});
		expect((await rowsOf(importedId)).map(({importId}) => importId)).toEqual([statement.id]);
	});

	const newPayment: EnableBankingTransaction = {
		entryReference: 'R-NEW',
		amount: '12.00',
		currency: 'EUR',
		creditDebitIndicator: 'DBIT',
		status: 'BOOK',
		bookingDate: '2026-04-28',
		valueDate: '2026-04-28',
		description: 'Example Shop',
	};
	it.each<[string, (joined: Awaited<ReturnType<typeof joinedOwner>>) => Promise<unknown>]>([
		['a sync that adds a transaction', ({owner, bank, synced}) => syncBank(owner, bank, synced.id, [newPayment])],
		[
			'a note on a transaction the join moved',
			({agent, bakery}) =>
				agent.patch(`/bank-transactions/${bakery.id}/note`).send({note: 'Example note'}).expect(200),
		],
		[
			'a category on one of the bank’s transactions',
			({agent, rent}) =>
				agent
					.patch(`/bank-transactions/${rent.id}/category`)
					.send({category: 'HOUSING_AND_UTILITIES'})
					.expect(200),
		],
		[
			'taking the tag off a transaction the join moved',
			({agent, bakery}) => agent.put(`/bank-transactions/${bakery.id}/tags`).send({tagIds: []}).expect(200),
		],
		[
			'leaving one of the bank’s transactions out of totals',
			({agent, rent}) =>
				agent
					.patch('/bank-transactions/bulk-left-out-of-totals')
					.send({transactionIds: [rent.id], leftOutOfTotals: true})
					.expect(200),
		],
		[
			'an import of the account’s statement',
			({agent}) =>
				drop(
					agent,
					Buffer.from(
						camt053([
							{
								iban: EXAMPLE_IBAN,
								sequence: '2',
								entries: [debit('25.00', '2026-01-05', 'Example Garage', 'R-E')],
							},
						]),
					),
				),
		],
	])('refuses to undo a join after %s, and changes nothing', async (_change, change) => {
		const joined = await joinedOwner();
		await change(joined);
		const changed = await stateOf(joined.owner.id);

		const refused = await joined.agent.post(undoPath(joined.joinUndo.undoId)).set('Origin', ORIGIN).expect(410);

		expect(refused.body).toEqual({
			statusCode: 410,
			code: 'undo_changed',
			message: "This account or its imports changed since the join, so it can't be undone.",
		});
		expect(await stateOf(joined.owner.id)).toEqual(changed);
	});

	it('undoes joins of accounts from one statement newest first, refusing the older one while the newer stands', async () => {
		const {owner, agent} = await createOwner();
		const statements = (
			await drop(
				agent,
				Buffer.from(
					camt053([
						{
							iban: EXAMPLE_IBAN,
							sequence: '1',
							entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')],
						},
						{
							iban: OTHER_EXAMPLE_IBAN,
							sequence: '1',
							entries: [debit('20.00', '2026-02-11', 'Example Market', 'R-B')],
						},
					]),
				),
			)
		).body as BankImportSummary;
		const byIban = await fixtures.bankAccounts.findBy({id: In(statements.accounts.map(({id}) => id))});
		const exampleId = byIban.find(({iban}) => iban === EXAMPLE_IBAN)!.id;
		const otherId = byIban.find(({iban}) => iban === OTHER_EXAMPLE_IBAN)!.id;
		const bank = await fixtures.createConnection(owner);
		const [exampleSynced, otherSynced] = await fixtures.createBankAccounts(bank, [
			{iban: EXAMPLE_IBAN},
			{iban: OTHER_EXAMPLE_IBAN},
		]);
		const beforeJoin = await stateOf(owner.id);
		await agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({
				join: [
					{importedAccountId: exampleId, syncedAccountId: exampleSynced.id},
					{importedAccountId: otherId, syncedAccountId: otherSynced.id},
				],
				keepApart: [],
			})
			.expect(204);
		const older = (await accountOf(agent, exampleSynced.id)).joinUndo!;
		const newer = (await accountOf(agent, otherSynced.id)).joinUndo!;
		const joined = await stateOf(owner.id);

		const refused = await agent.post(undoPath(older.undoId)).set('Origin', ORIGIN).expect(410);
		expect(refused.body).toMatchObject({code: 'undo_changed'});
		expect(await stateOf(owner.id)).toEqual(joined);
		await agent.post(undoPath(newer.undoId)).set('Origin', ORIGIN).expect(204);
		await agent.post(undoPath(older.undoId)).set('Origin', ORIGIN).expect(204);

		const undone = await stateOf(owner.id);
		expect({...undone, bank_account_kept_apart: []}).toEqual(beforeJoin);
		expect(undone.bank_account_kept_apart).toHaveLength(2);
	});

	it('answers another owner’s join undo with 404, says after the hour that it is too late, forgets the copy, and deletes it with the Wisp account', async () => {
		const {owner, agent, synced, joinUndo} = await joinedOwner();
		const other = await createOwner();
		await other.agent
			.post(undoPath(joinUndo.undoId))
			.set('Origin', ORIGIN)
			.expect(404, refusal(404, 'join_not_found'));
		const unchanged = await stateOf(owner.id);
		expect(await keptOf(joinUndo.undoId)).toMatchObject({rows: expect.any(Number), before: expect.any(Object)});
		expect((await keptOf(joinUndo.undoId)).rows).toBeGreaterThan(0);

		const minutesLater = (minutes: number) => new Date(Date.now() + minutes * 60_000);
		const now = jest.spyOn(app.get(Clock), 'now');
		try {
			const kept = await keptOf(joinUndo.undoId);
			now.mockReturnValue(minutesLater(59));
			await app.get(BankAccountJoinUndoService).deleteOld();
			expect(await keptOf(joinUndo.undoId)).toEqual(kept);

			now.mockReturnValue(minutesLater(61));
			const late = await agent.post(undoPath(joinUndo.undoId)).set('Origin', ORIGIN).expect(410);
			expect(late.body).toEqual({
				statusCode: 410,
				code: 'undo_expired',
				message: 'A join can be undone for one hour. That hour has passed.',
			});
			expect(await stateOf(owner.id)).toEqual(unchanged);
			expect((await accountOf(agent, synced.id)).joinUndo).toBeNull();

			await app.get(BankAccountJoinUndoService).deleteOld();
			expect(await keptOf(joinUndo.undoId)).toEqual({rows: 0, before: null});
			await agent.post(undoPath(joinUndo.undoId)).set('Origin', ORIGIN).expect(410);
			now.mockReturnValue(minutesLater(26 * 60));
			await app.get(BankAccountJoinUndoService).deleteOld();
			await agent
				.post(undoPath(joinUndo.undoId))
				.set('Origin', ORIGIN)
				.expect(404, refusal(404, 'join_not_found'));
		} finally {
			now.mockRestore();
		}

		const leaving = await joinedOwner();
		expect((await keptOf(leaving.joinUndo.undoId)).rows).toBeGreaterThan(0);
		await app.get(AccountDeletionService).remove(leaving.owner, {farewell: false});
		expect(await keptOf(leaving.joinUndo.undoId)).toBeUndefined();
		expect(
			await app
				.get(DataSource)
				.query(`SELECT 1 FROM "bank_account_join_undo_rows" WHERE "undoId" = $1`, [leaving.joinUndo.undoId]),
		).toEqual([]);
	});
});
