import type {BankImportSummary} from '@wisp/contracts';
import Redis from 'ioredis';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@modules/banking/banking.utils';
import {BankingConnectionLockService} from '@modules/banking/sync/banking-connection-lock.service';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {requestJoin, rowsOf, saveNeverSentRow} from '../../utils/account-join';
import {stopListening} from '../../utils/auth-utils';
import {
	accountReply,
	addBankAccount,
	addNeverSentRows,
	balanceFields,
	doubtfulRowsOf,
	fileConnection,
	importTables,
	moveToConnection,
	removeImport,
	resolveRow,
	setBalance,
} from '../../utils/bank-import-data';
import {STATEMENT_FILES, ofOtherAccount} from '../../utils/bank-import-files';
import {listenOnLoopback} from '../../utils/http-server';
import {importFile, importFiles} from '../../utils/import-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {holdRow, lockWaits, waitFor, waitForLocks} from '../../utils/wait-utils';

enableFileImportE2e();

describe('Bank imports alongside other writes', () => {
	jest.setTimeout(60_000);

	beforeEach(() => listenOnLoopback());
	afterEach(() => stopListening(getApp().getHttpServer()));

	const hold = (table: string, id: string) => holdRow(getApp().get(DataSource), table, id);
	function watchLeaseAttempts(connectionId: string, beforeFirst: () => Promise<unknown> = () => Promise.resolve()) {
		const redis = getApp().get<Redis>(REDIS);
		const set = redis.set.bind(redis) as (...args: unknown[]) => Promise<'OK' | null>;
		let attempts = 0;
		const spy = jest.spyOn(redis, 'set').mockImplementation(async (...args: unknown[]) => {
			if (args[0] === `banking:sync:${connectionId}`) {
				attempts += 1;
				if (attempts === 1) await beforeFirst();
			}
			return set(...args);
		});
		return {count: () => attempts, stop: () => spy.mockRestore()};
	}

	it('resolves a doubtful row of an imported-files account from a drop into a synced account alongside a balance save and another such drop', async () => {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const first = await importFiles(agent, [
			Buffer.from(
				camt053([
					ofOtherAccount([
						{amount: '-11.00', bookingDate: '2026-03-14'},
						{amount: '-11.00', bookingDate: '2026-03-16'},
					]),
				]),
			),
		]).expect(201);
		const fileAccountId = (first.body as BankImportSummary).accounts[0].id;
		const mixed = await importFiles(agent, [
			Buffer.from(
				camt053([
					{sequence: '1', entries: [{amount: '4.00', reference: 'SYNCED-1', bookingDate: '2026-03-15'}]},
					ofOtherAccount([
						{amount: '-11.00', bookingDate: '2026-03-15'},
						{amount: '-11.00', bookingDate: '2026-03-15'},
					]),
				]),
			),
		]).expect(201);
		expect(mixed.body).toMatchObject({rowsDoubtful: 2});
		const [row, otherRow] = (await agent.get(`/bank-imports/${mixed.body.id}/doubtful-rows`).expect(200)).body;
		const fileConnectionId = (await fileConnection(ownerId))!.id;
		const resolve = (rowId: string) =>
			resolveRow(agent, mixed.body.id, rowId, {decision: 'new'}).then((reply) => reply);

		const releaseSave = await hold('bank_accounts', fileAccountId);
		try {
			const save = setBalance(agent, fileConnectionId, fileAccountId, '50.00').then((reply) => reply);
			await waitForLocks(getApp().get(DataSource), 1);
			const resolution = resolve(row.id);
			await waitForLocks(getApp().get(DataSource), 2);
			await releaseSave();

			expect((await save).status).toBe(200);
			expect((await resolution).status).toBe(200);
		} finally {
			await releaseSave();
		}
		expect(await balanceFields(fileAccountId)).toMatchObject({currentBalanceAmount: '50.00000000'});

		const releaseImport = await hold('bank_accounts', fileAccountId);
		const leases = watchLeaseAttempts(synced.connectionId);
		try {
			const another = importFiles(agent, [
				Buffer.from(
					camt053([
						{sequence: '2', entries: [{amount: '6.00', reference: 'SYNCED-2', bookingDate: '2026-03-20'}]},
						ofOtherAccount([{amount: '-7.00', bookingDate: '2026-03-20'}]),
					]),
				),
			]).then((reply) => reply);
			await waitForLocks(getApp().get(DataSource), 1);
			const importAttempts = leases.count();
			const resolution = resolve(otherRow.id);
			await waitFor(
				async () => ({locks: await lockWaits(getApp().get(DataSource)), attempts: leases.count()}),
				({locks, attempts}) => locks > 1 || attempts > importAttempts,
			);
			await releaseImport();

			expect((await another).status).toBe(201);
			expect((await resolution).status).toBe(200);
		} finally {
			await releaseImport();
			leases.stop();
		}
		expect(await balanceFields(fileAccountId)).toMatchObject({currentBalanceAmount: '50.00000000'});
		expect(await importTables().transactions.countBy({bankAccountId: fileAccountId})).toBe(5);
	});

	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures and direct writes store only what the route can't: here a removal by a sync that ran before the account was kept from a removed bank.
	async function recordRemovedBySync(likeRowId: string): Promise<string> {
		const {doubtfulRows} = importTables();
		const {id: _id, ...asked} = await doubtfulRows.findOneByOrFail({id: likeRowId});
		const {id} = await doubtfulRows.save(
			doubtfulRows.create({
				...asked,
				kind: 'removed_by_sync',
				candidateTransactionIds: [],
				resolution: null,
				resolvedTransactionId: null,
			}),
		);
		return id;
	}

	async function keptAccountWithRemovedRow() {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const day = addDays(dateInAppTimeZone(new Date()), -10);
		const first = await importFiles(agent, [
			Buffer.from(
				camt053([
					ofOtherAccount([
						{amount: '-11.00', bookingDate: addDays(day, -1)},
						{amount: '-11.00', bookingDate: addDays(day, 1)},
					]),
				]),
			),
		]).expect(201);
		const fileAccountId = (first.body as BankImportSummary).accounts[0].id;
		const mixed = await importFiles(agent, [
			Buffer.from(
				camt053([
					{sequence: '1', entries: [{amount: '4.00', reference: 'SYNCED-1', bookingDate: day}]},
					ofOtherAccount([{amount: '-11.00', bookingDate: day}]),
				]),
			),
		]).expect(201);
		expect(mixed.body).toMatchObject({rowsDoubtful: 1});
		const [row] = (await agent.get(`/bank-imports/${mixed.body.id}/doubtful-rows`).expect(200)).body;
		const removedId = await recordRemovedBySync(row.id);
		return {
			agent,
			synced,
			fileAccountId,
			fileConnectionId: (await fileConnection(ownerId))!.id,
			importId: mixed.body.id as string,
			doubtfulId: row.id as string,
			removedId,
			addBack: () => addNeverSentRows(agent, mixed.body.id, [removedId]).then((reply) => reply),
		};
	}

	it('adds back a row a sync removed to an imported-files account from a drop into a synced account once a balance save in progress commits', async () => {
		const {agent, fileAccountId, fileConnectionId, addBack} = await keptAccountWithRemovedRow();
		const releaseSave = await hold('bank_accounts', fileAccountId);
		try {
			const save = setBalance(agent, fileConnectionId, fileAccountId, '60.00').then((reply) => reply);
			await waitForLocks(getApp().get(DataSource), 1);
			const addedBack = addBack();
			await waitForLocks(getApp().get(DataSource), 2);
			await releaseSave();

			expect((await save).status).toBe(200);
			const added = await addedBack;
			expect(added.status).toBe(200);
			expect(added.body).toMatchObject({rowsAdded: 2, rowsRemovedBySync: 0});
		} finally {
			await releaseSave();
		}
		expect(await balanceFields(fileAccountId)).toMatchObject({currentBalanceAmount: '60.00000000'});
		expect(await importTables().transactions.countBy({bankAccountId: fileAccountId})).toBe(3);
	});

	it('refuses to add back a row of a drop into a synced account while that connection syncs, also once an authorization took the account back to another bank, and adds nothing', async () => {
		const {agent, synced, fileAccountId, removedId, addBack} = await keptAccountWithRemovedRow();
		const syncRuns = await getApp().get(BankingConnectionLockService).acquire(synced.connectionId);
		try {
			const busy = await addBack();
			expect(busy.status).toBe(409);
			expect(busy.body).toMatchObject({code: 'account_busy'});

			const otherBank = await addBankAccount(agent, {}, {bankName: 'Example Bank'});
			await moveToConnection(fileAccountId, otherBank.connectionId);
			const stillBusy = await addBack();
			expect(stillBusy.status).toBe(409);
			expect(stillBusy.body).toMatchObject({code: 'account_busy'});
		} finally {
			syncRuns.stop();
			await syncRuns.release();
		}
		expect(await importTables().doubtfulRows.findOneByOrFail({id: removedId})).toMatchObject({resolution: null});
		expect(await importTables().transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
	});

	const takeBackOnNextLease = (bankAccountId: string, connectionId: string) =>
		watchLeaseAttempts(connectionId, () => moveToConnection(bankAccountId, connectionId));

	it('refuses to add back a row whose account an authorization takes back to its bank while the add waits for its locks, and adds nothing', async () => {
		const {synced, fileAccountId, removedId, addBack} = await keptAccountWithRemovedRow();
		const takenBack = takeBackOnNextLease(fileAccountId, synced.connectionId);
		try {
			const busy = await addBack();
			expect(busy.status).toBe(409);
			expect(busy.body).toMatchObject({code: 'account_busy'});
		} finally {
			takenBack.stop();
		}
		expect(await importTables().doubtfulRows.findOneByOrFail({id: removedId})).toMatchObject({resolution: null});
		expect(await importTables().transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
	});

	it('refuses to answer a doubtful row whose account an authorization takes back to its bank while the answer waits for its locks, and adds nothing', async () => {
		const {agent, synced, fileAccountId, importId, doubtfulId} = await keptAccountWithRemovedRow();
		const takenBack = takeBackOnNextLease(fileAccountId, synced.connectionId);
		try {
			const busy = await resolveRow(agent, importId, doubtfulId, {decision: 'new'});
			expect(busy.status).toBe(409);
			expect(busy.body).toMatchObject({code: 'account_busy'});
		} finally {
			takenBack.stop();
		}
		expect(await importTables().doubtfulRows.findOneByOrFail({id: doubtfulId})).toMatchObject({resolution: null});
		expect(await importTables().transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
	});

	it('refuses to remove an import whose account an authorization takes back to its bank while the removal waits for its locks, and deletes nothing', async () => {
		const {agent, synced, fileAccountId, importId, doubtfulId} = await keptAccountWithRemovedRow();
		const takenBack = takeBackOnNextLease(fileAccountId, synced.connectionId);
		try {
			const busy = await agent.delete(`/bank-imports/${importId}`).set('Origin', ORIGIN);
			expect(busy.status).toBe(409);
			expect(busy.body).toMatchObject({code: 'account_busy'});
		} finally {
			takenBack.stop();
		}
		expect(await importTables().imports.findOneBy({id: importId})).not.toBeNull();
		expect(await importTables().transactions.countBy({importId})).toBe(1);
		expect(await importTables().doubtfulRows.findOneByOrFail({id: doubtfulId})).toMatchObject({resolution: null});
	});

	const removeFiles = (agent: TestAgent, fileConnectionId: string) =>
		agent.delete(`/bank-connections/${fileConnectionId}`).send({confirmation: 'DELETE'}).expect(204);

	it.each(['answer', 'add'] as const)(
		'says the row is not found when the imported files are removed while the %s waits for its locks, its account by then back at its bank',
		async (action) => {
			const {agent, synced, fileAccountId, fileConnectionId, importId, doubtfulId, removedId, addBack} =
				await keptAccountWithRemovedRow();
			const filesRemoved = watchLeaseAttempts(synced.connectionId, async () => {
				await moveToConnection(fileAccountId, synced.connectionId);
				await removeFiles(agent, fileConnectionId);
			});
			try {
				const reply =
					action === 'add'
						? await addBack()
						: await resolveRow(agent, importId, doubtfulId, {decision: 'new'});
				expect(reply.body).toMatchObject({code: 'row_not_found'});
				expect(reply.status).toBe(404);
			} finally {
				filesRemoved.stop();
			}
			const kept = await importTables().doubtfulRows.findOneByOrFail({
				id: action === 'add' ? removedId : doubtfulId,
			});
			expect(kept).toMatchObject({resolution: null});
			expect(await importTables().transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
		},
	);

	it('removes the rows an import added to a synced account when the imported files are removed while the removal waits for its locks', async () => {
		const {agent, synced, fileConnectionId, importId} = await keptAccountWithRemovedRow();
		expect(await importTables().transactions.countBy({bankAccountId: synced.id})).toBe(1);
		const filesRemoved = watchLeaseAttempts(synced.connectionId, () => removeFiles(agent, fileConnectionId));
		try {
			await removeImport(agent, importId);
		} finally {
			filesRemoved.stop();
		}
		expect(await importTables().imports.findOneBy({id: importId})).toBeNull();
		expect(await importTables().transactions.countBy({bankAccountId: synced.id})).toBe(0);
	});

	async function joinableAccountWithOpenRows() {
		const {agent} = await createOwner();
		const lookAlikes = await importFiles(agent, [
			Buffer.from(
				camt053([
					ofOtherAccount([
						{amount: '-11.00', bookingDate: '2026-03-14'},
						{amount: '-11.00', bookingDate: '2026-03-16'},
					]),
				]),
			),
		]).expect(201);
		const importedId = (lookAlikes.body as BankImportSummary).accounts[0].id;
		const asking = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						...ofOtherAccount([
							{amount: '-11.00', bookingDate: '2026-03-15'},
							{amount: '-5.00', bookingDate: '2026-03-18'},
						]),
						sequence: '2',
					},
				]),
			),
		]).expect(201);
		expect(asking.body).toMatchObject({rowsAdded: 1, rowsDoubtful: 1});
		const importId: string = asking.body.id;
		const [question] = await doubtfulRowsOf(agent, importId);
		const neverSent = await saveNeverSentRow(importId, importedId, '2026-03-20', '-12.00');
		const synced = await addBankAccount(agent, {iban: OTHER_EXAMPLE_IBAN});
		return {
			agent,
			importId,
			importedId,
			synced,
			openRowIds: [question.id, neverSent.id],
			join: () => requestJoin(agent, {join: [{importedAccountId: importedId, syncedAccountId: synced.id}]}),
			act: {
				add: () => addNeverSentRows(agent, importId, [neverSent.id]),
				'answer "different"': () => resolveRow(agent, importId, question.id, {decision: 'new'}),
				'answer "same"': () =>
					resolveRow(agent, importId, question.id, {
						decision: 'duplicate',
						transactionId: question.candidates[0].id,
					}),
				remove: () => agent.delete(`/bank-imports/${importId}`).set('Origin', ORIGIN),
			},
		};
	}

	type Joinable = Awaited<ReturnType<typeof joinableAccountWithOpenRows>>;
	type ImportAction = keyof Joinable['act'];

	async function actDuringJoin({importedId, join, act}: Joinable, action: ImportAction) {
		const release = await hold('bank_accounts', importedId);
		try {
			const joining = join().then((reply) => reply);
			await waitForLocks(getApp().get(DataSource), 1);
			const acting = act[action]().then((reply) => reply);
			await waitForLocks(getApp().get(DataSource), 2);
			await release();
			expect((await joining).status).toBe(204);
			return await acting;
		} finally {
			await release();
		}
	}

	async function actDuringJoinUndo({agent, synced, join, act}: Joinable, action: ImportAction) {
		await join().expect(204);
		const {undoId} = (await accountReply(agent, synced.id))!.joinUndo!;
		const undone = watchLeaseAttempts(synced.connectionId, () =>
			agent.post(`/bank-connections/join/undo/${undoId}`).expect(204),
		);
		try {
			return await act[action]();
		} finally {
			undone.stop();
		}
	}

	it.each<{change: 'join' | 'join undo'; action: ImportAction; retry: number; amounts: string[]}>([
		{change: 'join', action: 'add', retry: 200, amounts: ['-11', '-11', '-5', '-12']},
		{change: 'join', action: 'answer "different"', retry: 200, amounts: ['-11', '-11', '-11', '-5']},
		{change: 'join', action: 'answer "same"', retry: 200, amounts: ['-11', '-11', '-5']},
		{change: 'join', action: 'remove', retry: 204, amounts: ['-11', '-11']},
		{change: 'join undo', action: 'add', retry: 200, amounts: ['-11', '-11', '-5', '-12']},
		{change: 'join undo', action: 'answer "different"', retry: 200, amounts: ['-11', '-11', '-11', '-5']},
		{change: 'join undo', action: 'answer "same"', retry: 200, amounts: ['-11', '-11', '-5']},
		{change: 'join undo', action: 'remove', retry: 204, amounts: ['-11', '-11']},
	])(
		'refuses a change to an import ($action) when a $change moves its rows to another account while the change waits for its locks, writes nothing, and changes the account now holding them when asked again',
		async ({change, action, retry, amounts}) => {
			const joinable = await joinableAccountWithOpenRows();
			const {importId, importedId, synced, openRowIds, act} = joinable;
			const [holderId, otherId] = change === 'join' ? [synced.id, importedId] : [importedId, synced.id];
			const amountsOf = async (bankAccountId: string) =>
				(await rowsOf(bankAccountId)).map(({amount}) => String(Number(amount)));

			const busy = await (change === 'join' ? actDuringJoin : actDuringJoinUndo)(joinable, action);

			expect(busy.body).toMatchObject({code: 'account_busy'});
			expect(busy.status).toBe(409);
			expect(await importTables().imports.findOneByOrFail({id: importId})).toMatchObject({
				bankAccountIds: [holderId],
				rowsAdded: 1,
				rowsAlreadyPresent: 0,
			});
			for (const id of openRowIds) {
				expect(await importTables().doubtfulRows.findOneByOrFail({id})).toMatchObject({
					bankAccountId: holderId,
					resolution: null,
				});
			}
			expect(await amountsOf(holderId)).toEqual(['-11', '-11', '-5']);
			expect(await amountsOf(otherId)).toEqual([]);

			expect((await act[action]()).status).toBe(retry);
			expect(await amountsOf(holderId)).toEqual(amounts);
			expect(await amountsOf(otherId)).toEqual([]);
		},
	);

	it('waits for a running sync of the account and refuses an import or its removal while it keeps running', async () => {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const imported = await importFile(agent, STATEMENT_FILES[0]);
		const lock = await getApp().get(BankingConnectionLockService).acquire(synced.connectionId);

		try {
			const busyImport = await importFiles(agent, [STATEMENT_FILES[2]]).expect(409);
			expect(busyImport.body).toMatchObject({code: 'account_busy'});
			const busyRemoval = await agent
				.delete(`/bank-imports/${imported.body.id}`)
				.set('Origin', ORIGIN)
				.expect(409);
			expect(busyRemoval.body).toMatchObject({code: 'account_busy'});
		} finally {
			lock.stop();
			await lock.release();
		}

		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(1);
		expect(await importTables().transactions.countBy({importId: imported.body.id})).toBe(3);
	});
});
