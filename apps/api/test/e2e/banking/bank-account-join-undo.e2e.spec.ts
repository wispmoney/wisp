import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankConnection as BankConnectionResponse, TagWithCount} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankAccountKeptApart} from '@modules/banking/connections/bank-account-kept-apart.entity';
import {
	CORRECTION_UNDO_QUEUE,
	DELETE_OLD_CORRECTION_UNDOS_JOB,
} from '@modules/banking/corrections/correction-undo-queue.constants';
import {RecurringSeriesCancellation} from '@modules/banking/recurring/recurring-series-cancellation.entity';
import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {storedBankAccount} from '../../utils/account-history';
import {
	debit,
	importStatement,
	joinCandidates,
	purchase,
	requestJoin,
	rowsOf,
	saveNeverSentRow,
} from '../../utils/account-join';
import {listedImport, neverSentRowsOf} from '../../utils/bank-import-data';
import {undoPath as correctionUndoPath, recordedCorrection} from '../../utils/correction-undo-utils';
import {runJob} from '../../utils/job-utils';
import {createOwner, storeBankData} from '../../utils/owner';
import {recurringOf} from '../../utils/recurring-utils';
import {refusal} from '../../utils/refusal';

enableFileImportE2e();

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
	recurring_series_cancellations: 't."accountId" = $1',
	correction_undo_rows: 't."undoId" IN (SELECT id FROM correction_undos WHERE "accountId" = $1)',
};

describe('Undoing a join of an imported account into a synced one', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let connections: Repository<BankConnection>;
	let bankAccounts: Repository<BankAccount>;
	let imports: Repository<BankImport>;

	beforeAll(() => {
		app = getApp();
		connections = app.get(getRepositoryToken(BankConnection));
		bankAccounts = app.get(getRepositoryToken(BankAccount));
		imports = app.get(getRepositoryToken(BankImport));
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

	async function syncBank(ownerId: string, bankAccountId: string, fetched: EnableBankingTransaction[]) {
		const writer = app.get(AccountHistoryWriterService);
		const bankAccount = await storedBankAccount(bankAccountId);
		const connection = bankAccount.bankConnection;
		await writer.write(ownerId, {syncedConnectionIds: [connection.id]}, (write) =>
			writer.recordBankFetch(write, {
				bankAccount,
				connection,
				transactions: fetched,
				fetchOptions: {strategy: 'default', dateFrom: '2026-04-20'},
				succeeded: true,
				complete: false,
				fetchedThrough: '2026-05-01',
			}),
		);
	}

	async function decideOnUndetectedSeries(ownerId: Account['id'], transactionIds: string[]) {
		const decision = {accountId: ownerId, seriesKey: 'example-series', transactionIds};
		const dataSource = app.get(DataSource);
		await dataSource.getRepository(RecurringSeriesHide).insert(decision);
		await dataSource
			.getRepository(RecurringSeriesCancellation)
			.insert({...decision, cancelledOn: '2026-04-20', cadence: 'MONTHLY', amountKind: 'FIXED'});
	}

	function keepApartPairNotOnOffer(
		ownerId: Account['id'],
		importedBankAccountId: string,
		syncedBankAccountId: string,
	) {
		return app
			.get(DataSource)
			.getRepository(BankAccountKeptApart)
			.insert({accountId: ownerId, importedBankAccountId, syncedBankAccountId});
	}

	async function joinedOwner({rentLeftOut = false}: {rentLeftOut?: boolean} = {}) {
		const owner = await createOwner();
		const {agent} = owner;
		const {
			importId,
			accountIds: [importedId, leftId],
		} = await importStatement(agent, [
			{
				iban: EXAMPLE_IBAN,
				entries: [
					debit('10.00', '2026-02-10', 'Example Bakery', 'R-A'),
					debit('20.00', '2026-03-15', 'Example Market', 'R-B'),
					debit('30.00', '2026-03-20', 'Example Cafe', 'R-C'),
				],
			},
			{iban: OTHER_EXAMPLE_IBAN, entries: [debit('15.00', '2026-03-12', 'Example Books', 'R-D')]},
		]);
		await saveNeverSentRow(importId, importedId, '2026-02-20', '-12.00');
		await saveNeverSentRow(importId, leftId, '2026-03-13', '-16.00');
		const [bakery, market, cafe] = await rowsOf(importedId);
		await agent.patch(`/bank-transactions/${market.id}/category`).send({category: 'GROCERIES'}).expect(200);
		await agent.patch(`/bank-transactions/${market.id}/note`).send({note: 'Weekly shop'}).expect(200);
		const tag = (await agent.post('/tags').send({name: 'Household'}).expect(201)).body as TagWithCount;
		for (const {id} of [bakery, market])
			await agent
				.put(`/bank-transactions/${id}/tags`)
				.send({tagIds: [tag.id]})
				.expect(200);
		await decideOnUndetectedSeries(owner.id, [bakery.id, market.id]);
		const files = await connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		await agent
			.patch(`/bank-connections/${files.id}/accounts/${importedId}`)
			.send({alias: 'Example joint account'})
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
					],
				},
			],
		});
		const synced = bank.bankAccounts[0];
		const elsewhere = await storeBankData(agent, {
			accounts: [{transactions: [purchase('2026-03-18', '-30.00', 'Example Garden')]}],
		});
		const otherBank = elsewhere.bankAccounts[0];
		await agent
			.put(`/bank-transactions/${otherBank.transactionIds[0]}/tags`)
			.send({tagIds: [tag.id]})
			.expect(200);
		await keepApartPairNotOnOffer(owner.id, importedId, otherBank.id);
		const {body: leftOut} = await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({
				transactionIds: [cafe.id, ...synced.transactionIds.slice(0, rentLeftOut ? 2 : 1)],
				leftOutOfTotals: true,
			})
			.expect(200);
		const beforeJoin = await stateOf(owner.id);
		await requestJoin(agent, {join: [{importedAccountId: importedId, syncedAccountId: synced.id}]}).expect(204);
		const {joinUndo} = await accountOf(agent, synced.id);
		return {
			owner,
			agent,
			importId,
			importedId,
			leftId,
			bakeryId: bakery.id,
			rentId: synced.transactionIds[1],
			synced,
			beforeJoin,
			joinUndo: joinUndo!,
			leftOutUndoId: leftOut.undoId as string,
		};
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

	it('undoes a join within the hour, after a sync that changed nothing: the imported account, its import and every transaction with the owner’s edits come back as they were, the bank’s account keeps only its own, the pair is not offered again, undoing again changes nothing, and a change from before the join can still be undone', async () => {
		const {owner, agent, importId, importedId, leftId, synced, beforeJoin, joinUndo, leftOutUndoId} =
			await joinedOwner();
		expect(beforeJoin.bank_account_kept_apart).toHaveLength(1);
		expect(beforeJoin.correction_undo_rows).toHaveLength(2);
		expect(beforeJoin.bank_imports).toHaveLength(1);
		expect(joinUndo).toEqual({
			undoId: expect.any(String),
			importedAccountId: importedId,
			undoableUntil: expect.any(String),
			undoableForMs: expect.any(Number),
		});
		expect(Date.parse(joinUndo.undoableUntil) - Date.now()).toBeGreaterThan(59 * 60_000);
		expect(Date.parse(joinUndo.undoableUntil) - Date.now()).toBeLessThanOrEqual(60 * 60_000);
		expect(joinUndo.undoableForMs).toBeGreaterThan(59 * 60_000);
		expect(joinUndo.undoableForMs).toBeLessThanOrEqual(60 * 60_000);
		expect(await bankAccounts.findOneBy({id: importedId})).toBeNull();
		await syncBank(owner.id, synced.id, []);
		expect(await listedImport(agent, importId)).toMatchObject({rowsNotInBank: 2, rowsRemovedBySync: 1});

		await agent.post(undoPath(joinUndo.undoId)).expect(204);

		expect(await listedImport(agent, importId)).toMatchObject({rowsNotInBank: 2, rowsRemovedBySync: 0});
		expect(
			(await neverSentRowsOf(agent, importId)).map(({bankAccountId, row}) => [bankAccountId, row.amount]),
		).toEqual([
			[importedId, '-12.00'],
			[leftId, '-16.00'],
		]);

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
		expect(await joinCandidates(agent)).toEqual([]);
		expect((await accountOf(agent, synced.id)).joinUndo).toBeNull();
		expect(await accountOf(agent, importedId)).toMatchObject({alias: 'Example joint account', joinUndo: null});

		await agent.post(undoPath(joinUndo.undoId)).expect(204);
		expect(await stateOf(owner.id)).toEqual(undone);

		await agent.post(correctionUndoPath(leftOutUndoId)).expect(200, {restored: 2, skipped: 0});
	});

	it('undoes a join without bringing back what a change undone since had recorded', async () => {
		const {agent, joinUndo, leftOutUndoId} = await joinedOwner();
		await agent.post(correctionUndoPath(leftOutUndoId)).expect(200, {restored: 0, skipped: 2});

		await agent.post(undoPath(joinUndo.undoId)).expect(204);

		expect(await recordedCorrection(leftOutUndoId)).toEqual({rows: 0, correction: null});
		await agent.post(correctionUndoPath(leftOutUndoId)).expect(200, {restored: 0, skipped: 2});
	});

	it('undoes a join and leaves a bank’s transaction the owner edited since alone when a change from before the join is undone', async () => {
		const {agent, joinUndo, leftOutUndoId, rentId} = await joinedOwner({rentLeftOut: true});
		const rent = `/bank-transactions/${rentId}`;
		for (const leftOutOfTotals of [false, true])
			await agent.patch(`${rent}/left-out-of-totals`).send({leftOutOfTotals}).expect(200);
		await agent.post(undoPath(joinUndo.undoId)).expect(204);

		await agent.post(correctionUndoPath(leftOutUndoId)).expect(200, {restored: 2, skipped: 1});

		expect((await agent.get(rent).expect(200)).body).toMatchObject({leftOutOfTotals: true});
	});

	it('undoes a join after its imported-files connection was removed, filing the account and its import under a new one', async () => {
		const owner = await createOwner();
		const {agent} = owner;
		const {
			importId: statementId,
			accountIds: [importedId],
		} = await importStatement(agent, [
			{iban: EXAMPLE_IBAN, entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')]},
		]);
		const removedFiles = await connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		const bank = await storeBankData(agent, {accounts: [{iban: EXAMPLE_IBAN}]});
		const synced = bank.bankAccounts[0];
		await requestJoin(agent, {join: [{importedAccountId: importedId, syncedAccountId: synced.id}]}).expect(204);
		expect(await imports.findOneByOrFail({id: statementId})).toMatchObject({bankConnectionId: bank.connectionId});
		await agent.delete(`/bank-connections/${removedFiles.id}`).send({confirmation: 'DELETE'}).expect(204);
		const {joinUndo} = await accountOf(agent, synced.id);

		await agent.post(undoPath(joinUndo!.undoId)).expect(204);

		const files = await connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		expect(files.id).not.toBe(removedFiles.id);
		expect(await storedBankAccount(importedId)).toMatchObject({bankConnection: {id: files.id}});
		expect(await imports.findOneByOrFail({id: statementId})).toMatchObject({
			bankConnectionId: files.id,
			bankAccountIds: [importedId],
		});
		expect((await rowsOf(importedId)).map(({importId}) => importId)).toEqual([statementId]);
	});

	it('names the account that stays as the one a recurring payment is paid from after a join, and the imported account after its undo', async () => {
		const {agent} = await createOwner();
		const {
			accountIds: [importedId],
		} = await importStatement(agent, [
			{
				iban: EXAMPLE_IBAN,
				entries: ['2026-02-10', '2026-03-10', '2026-04-10'].map((date, index) =>
					debit('29.99', date, 'Example Gym', `R-${index}`),
				),
			},
		]);
		const bank = await storeBankData(agent, {accounts: [{iban: EXAMPLE_IBAN}]});
		const synced = bank.bankAccounts[0];
		const paidFrom = async () =>
			(await recurringOf(agent).named('Example Gym', '2026-04-20')).map(({bankAccountId}) => bankAccountId);
		expect(await paidFrom()).toEqual([importedId]);

		await requestJoin(agent, {join: [{importedAccountId: importedId, syncedAccountId: synced.id}]}).expect(204);

		expect(await paidFrom()).toEqual([synced.id]);
		const {joinUndo} = await accountOf(agent, synced.id);
		await agent.post(undoPath(joinUndo!.undoId)).expect(204);
		expect(await paidFrom()).toEqual([importedId]);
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
		['a sync that adds a transaction', ({owner, synced}) => syncBank(owner.id, synced.id, [newPayment])],
		[
			'a note on a transaction the join moved',
			({agent, bakeryId}) =>
				agent.patch(`/bank-transactions/${bakeryId}/note`).send({note: 'Example note'}).expect(200),
		],
		[
			'a category on one of the bank’s transactions',
			({agent, rentId}) =>
				agent
					.patch(`/bank-transactions/${rentId}/category`)
					.send({category: 'HOUSING_AND_UTILITIES'})
					.expect(200),
		],
		[
			'taking the tag off a transaction the join moved',
			({agent, bakeryId}) => agent.put(`/bank-transactions/${bakeryId}/tags`).send({tagIds: []}).expect(200),
		],
		[
			'leaving one of the bank’s transactions out of totals',
			({agent, rentId}) =>
				agent
					.patch('/bank-transactions/bulk-left-out-of-totals')
					.send({transactionIds: [rentId], leftOutOfTotals: true})
					.expect(200),
		],
		[
			'an import of the account’s statement',
			({agent}) =>
				importStatement(agent, [
					{
						iban: EXAMPLE_IBAN,
						sequence: '2',
						entries: [debit('25.00', '2026-01-05', 'Example Garage', 'R-E')],
					},
				]),
		],
	])('refuses to undo a join after %s, and changes nothing', async (_change, change) => {
		const joined = await joinedOwner();
		await change(joined);
		const changed = await stateOf(joined.owner.id);

		const refused = await joined.agent.post(undoPath(joined.joinUndo.undoId)).expect(410);

		expect(refused.body).toEqual({
			statusCode: 410,
			code: 'undo_changed',
			message: "This account or its imports changed since the join, so it can't be undone.",
		});
		expect(await stateOf(joined.owner.id)).toEqual(changed);
	});

	it('undoes joins of accounts from one statement newest first, refusing the older one while the newer stands', async () => {
		const owner = await createOwner();
		const {agent} = owner;
		const {
			accountIds: [exampleId, otherId],
		} = await importStatement(agent, [
			{iban: EXAMPLE_IBAN, entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')]},
			{iban: OTHER_EXAMPLE_IBAN, entries: [debit('20.00', '2026-02-11', 'Example Market', 'R-B')]},
		]);
		const bank = await storeBankData(agent, {accounts: [{iban: EXAMPLE_IBAN}, {iban: OTHER_EXAMPLE_IBAN}]});
		const [exampleSynced, otherSynced] = bank.bankAccounts;
		const beforeJoin = await stateOf(owner.id);
		await requestJoin(agent, {
			join: [
				{importedAccountId: exampleId, syncedAccountId: exampleSynced.id},
				{importedAccountId: otherId, syncedAccountId: otherSynced.id},
			],
		}).expect(204);
		const older = (await accountOf(agent, exampleSynced.id)).joinUndo!;
		const newer = (await accountOf(agent, otherSynced.id)).joinUndo!;
		const joined = await stateOf(owner.id);

		const refused = await agent.post(undoPath(older.undoId)).expect(410);
		expect(refused.body).toMatchObject({code: 'undo_changed'});
		expect(await stateOf(owner.id)).toEqual(joined);
		await agent.post(undoPath(newer.undoId)).expect(204);
		await agent.post(undoPath(older.undoId)).expect(204);

		const undone = await stateOf(owner.id);
		expect({...undone, bank_account_kept_apart: []}).toEqual(beforeJoin);
		expect(undone.bank_account_kept_apart).toHaveLength(2);
	});

	it('answers another owner’s join undo with 404, says after the hour that it is too late, forgets the copy, and deletes it with the Wisp account', async () => {
		const {owner, agent, synced, joinUndo} = await joinedOwner();
		const other = await createOwner();
		await other.agent.post(undoPath(joinUndo.undoId)).expect(404, refusal(404, 'join_not_found'));
		const unchanged = await stateOf(owner.id);
		expect(await keptOf(joinUndo.undoId)).toMatchObject({rows: expect.any(Number), before: expect.any(Object)});
		expect((await keptOf(joinUndo.undoId)).rows).toBeGreaterThan(0);

		const minutesLater = (minutes: number) => new Date(Date.now() + minutes * 60_000);
		const now = jest.spyOn(app.get(Clock), 'now');
		try {
			const kept = await keptOf(joinUndo.undoId);
			now.mockReturnValue(minutesLater(59));
			await runJob({queue: CORRECTION_UNDO_QUEUE, job: DELETE_OLD_CORRECTION_UNDOS_JOB});
			expect(await keptOf(joinUndo.undoId)).toEqual(kept);

			now.mockReturnValue(minutesLater(61));
			const late = await agent.post(undoPath(joinUndo.undoId)).expect(410);
			expect(late.body).toEqual({
				statusCode: 410,
				code: 'undo_expired',
				message: 'A join can be undone for one hour. That hour has passed.',
			});
			expect(await stateOf(owner.id)).toEqual(unchanged);
			expect((await accountOf(agent, synced.id)).joinUndo).toBeNull();

			await runJob({queue: CORRECTION_UNDO_QUEUE, job: DELETE_OLD_CORRECTION_UNDOS_JOB});
			expect(await keptOf(joinUndo.undoId)).toEqual({rows: 0, before: null});
			await agent.post(undoPath(joinUndo.undoId)).expect(410);
			now.mockReturnValue(minutesLater(26 * 60));
			await runJob({queue: CORRECTION_UNDO_QUEUE, job: DELETE_OLD_CORRECTION_UNDOS_JOB});
			await agent.post(undoPath(joinUndo.undoId)).expect(404, refusal(404, 'join_not_found'));
		} finally {
			now.mockRestore();
		}

		const leaving = await joinedOwner();
		expect((await keptOf(leaving.joinUndo.undoId)).rows).toBeGreaterThan(0);
		await leaving.agent.delete('/accounts/me').send({password: leaving.owner.credentials.password}).expect(204);
		expect(await keptOf(leaving.joinUndo.undoId)).toBeUndefined();
		expect(
			await app
				.get(DataSource)
				.query(`SELECT 1 FROM "bank_account_join_undo_rows" WHERE "undoId" = $1`, [leaving.joinUndo.undoId]),
		).toEqual([]);
	});
});
