import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {
	BankAccountJoinCandidate,
	BankImportList,
	BankImportNeverSentRow,
	BankImportSummary,
	DataCoverage,
	TagWithCount,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {In, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccountKeptApart} from '@modules/banking/bank-account-kept-apart.entity';
import {AccountHistoryWriterService} from '@modules/banking/services/account-history-writer.service';
import {DerivedDataRefreshService} from '@modules/banking/services/derived-data-refresh.service';
import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {type CamtEntry, EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

enableFileImportE2e();

const ORIGIN = 'http://localhost:5173';
const CANDIDATES = '/bank-connections/join-candidates';
const JOIN = '/bank-connections/join';
const REVOLUT_HEADER = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

describe('Joining imported accounts into synced ones', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let fixtures: BankingFixtures;
	let accounts: Repository<Account>;
	let imports: Repository<BankImport>;
	let keptApart: Repository<BankAccountKeptApart>;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		accounts = app.get(getRepositoryToken(Account));
		imports = app.get(getRepositoryToken(BankImport));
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

	const rowsOf = (bankAccountId: string) =>
		fixtures.transactions.find({where: {bankAccountId}, order: {bookingDate: 'ASC'}});

	it('offers an imported account with the IBAN and currency of a newly synced one, joins it with the bank’s rows winning and the owner’s edits kept, keeps their shared import with the account left behind, and never offers a pair kept apart again', async () => {
		const {owner, agent} = await createOwner();
		// Before connecting the bank, the owner imports its statements, with another account's, and a Revolut export
		// that names no IBAN.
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

		// Then connects both banks: their accounts as a first sync stores them, final for 9 March to 22 April.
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
					importedTransactionCount: 3,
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
		// Not answering changes nothing: both accounts stay, and so does the question.
		expect(await rowsOf(importedId)).toHaveLength(3);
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
		// The bank's row stands in for the imported one and carries the owner's edits; the row from before sync
		// covers anything moves over; the one the bank never sent on a final day goes, to be added back if wanted.
		const joined = await rowsOf(synced.id);
		expect(joined.map(({bookingDate, amount, importId}) => [bookingDate, amount, importId])).toEqual([
			['2026-02-10', '-10.00000000', statement.id],
			['2026-03-15', '-20.00000000', null],
			['2026-03-25', '-40.00000000', null],
		]);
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
			['removed_by_sync', synced.id, '-30.00'],
		]);
		const listed = ((await agent.get('/bank-imports').expect(200)).body as BankImportList).imports;
		expect(listed.find(({id}) => id === statement.id)!.accounts.map(({id}) => id)).toEqual(
			expect.arrayContaining([synced.id, leftId]),
		);
		// The import still holds the other account's rows, so it stays filed with the imported files.
		const files = await fixtures.connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		expect(await imports.findOneByOrFail({id: statement.id})).toMatchObject({bankConnectionId: files.id});

		// The pair kept apart stays apart, and is never offered again.
		expect(await rowsOf(revolutImportedId)).toHaveLength(1);
		expect(await rowsOf(revolutSynced.id)).toHaveLength(0);
		expect(await candidatesOf(agent)).toEqual([]);

		// Removing the bank later leaves the other account its import: its rows, closing balance and covered days.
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
		// Owners each import a Revolut export, then connect Revolut with a current and a savings account in euros.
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
		// A payment the bank already sent, weeks later.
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

		// An imported savings account (one kept from a removed bank keeps its type) is offered only the savings account.
		const typed = await revolutOwner([{name: 'Card', cashAccountType: 'CARD'}]);
		await fixtures.bankAccounts.update({id: typed.importedId}, {cashAccountType: 'SVGS'});
		expect(await candidatesOf(typed.agent)).toEqual([
			expect.objectContaining({
				importedAccountId: typed.importedId,
				syncedAccountId: typed.savings.id,
				match: 'bank',
			}),
		]);

		// A synced account another import matches by IBAN is offered by IBAN only, until that pair is kept apart.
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
		// The bank reports the IBAN the statement named once the import is stored.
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

		// Keeping both pairs apart stores both, and neither is offered again.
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

		// One account joins one account only.
		await agent
			.post(JOIN)
			.set('Origin', ORIGIN)
			.send({join: [toCurrent, toSavings], keepApart: []})
			.expect(400);
		expect(await rowsOf(importedId)).toHaveLength(3);

		// Joining it into the current account, with the savings pair unticked, joins it and stores no pair: the
		// imported account is gone.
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
		// Its import now names only the bank's account, and goes with that bank.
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
		// Another tab keeps the second pair apart while the first joins.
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
		// The refresh after the first join fails too: the refusal is still the answer.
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
		expect(notOffered.body).toMatchObject({
			message: 'These accounts can no longer be joined. Reload and try again.',
		});
		await join({join: [], keepApart: [{importedAccountId: importedId, syncedAccountId: otherBank.id}]}).expect(409);
		await join({join: [{importedAccountId: importedId, syncedAccountId: theirs.id}], keepApart: []}).expect(404);
		await join({join: [{importedAccountId: synced.id, syncedAccountId: importedId}], keepApart: []}).expect(409);
		await join({
			join: [{importedAccountId: importedId, syncedAccountId: synced.id}],
			keepApart: [{importedAccountId: importedId, syncedAccountId: synced.id}],
		}).expect(400);

		expect(await rowsOf(importedId)).toHaveLength(1);
		expect(await candidatesOf(agent)).toEqual([
			expect.objectContaining({importedAccountId: importedId, syncedAccountId: synced.id, match: 'bank'}),
		]);
	});
});
