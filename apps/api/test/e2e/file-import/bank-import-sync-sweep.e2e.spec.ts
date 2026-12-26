import type {BankImportSummary} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {RecurringSeriesCancellation} from '@modules/banking/recurring/recurring-series-cancellation.entity';
import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {
	addBankAccount,
	addNeverSentRows,
	createTag,
	doubtfulRowsOf,
	editRow,
	importTables,
	listedImport,
	moveToConnection,
	neverSentRowsOf,
	removeImport,
	resolveRow,
} from '../../utils/bank-import-data';
import {ofOtherAccount} from '../../utils/bank-import-files';
import {bookedPayment, openDeliveringBank} from '../../utils/bank-sync-utils';
import {undoPath} from '../../utils/correction-undo-utils';
import {importFile, importFiles} from '../../utils/import-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {holdRow, waitForLocks} from '../../utils/wait-utils';

enableFileImportE2e();

describe('Bank sync sweeps of imported rows', () => {
	jest.setTimeout(60_000);

	const seriesHides = () => getApp().get(DataSource).getRepository(RecurringSeriesHide);
	const seriesCancellations = () => getApp().get(DataSource).getRepository(RecurringSeriesCancellation);

	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures and direct writes store only what the route can't: here a hidden and cancelled series the recurring job didn't find.
	const decideOnSeries = async (accountId: string, transactionIds: string[]) => {
		const decision = {accountId, seriesKey: 'example-sweep-series', transactionIds};
		await seriesHides().insert(decision);
		await seriesCancellations().insert({
			...decision,
			cancelledOn: '2026-04-20',
			cadence: 'MONTHLY',
			amountKind: 'FIXED',
		});
	};

	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures and direct writes store only what the route can't: here bank rows whose imported twins no sync took over.
	const storeBankRowsBesideTwins = (
		bankAccountId: string,
		rows: Array<{amount: string; bookingDate: string; valueDate: string}>,
	) =>
		new BankingFixtures(getApp()).createTransactions(
			{id: bankAccountId},
			rows.map((row) => ({...row, amountInBaseCurrency: row.amount, baseAmountMethod: 'SAME'})),
		);

	it('sweeps imported rows sync never sent off the days it is final for, moving their edits so that undoing an earlier change keeps them, and never sweeps a row the owner added', async () => {
		const {id: ownerId, agent} = await createOwner();
		const account = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const entry = (amount: string, bookingDate: string, info: string, reference?: string) => ({
			amount,
			bookingDate,
			info,
			...(reference ? {reference} : {}),
		});
		const imported = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							entry('12.00', '2026-03-04', 'Example Early', 'FILE-SWEEP-1'),
							entry('12.00', '2026-03-04', 'Example Early', 'FILE-SWEEP-2'),
							entry('9.00', '2026-03-09', 'Example Margin', 'FILE-SWEEP-3'),
							entry('9.50', '2026-03-10', 'Example Edge', 'FILE-SWEEP-4'),
							entry('25.00', '2026-03-15', 'Example Shop', 'FILE-SWEEP-5'),
							entry('15.00', '2026-03-18', 'Example Kiosk', 'FILE-SWEEP-6'),
							entry('15.00', '2026-03-18', 'Example Kiosk Corner', 'FILE-SWEEP-7'),
							entry('40.00', '2026-03-20', 'Example Pharmacy', 'FILE-SWEEP-8'),
							{amount: '0.40', bookingDate: null, valueDate: '2026-03-22', info: 'Example Pocket'},
							entry('5.00', '2026-03-26', 'Example Late', 'FILE-SWEEP-10'),
							entry('5.00', '2026-03-26', 'Example Late', 'FILE-SWEEP-12'),
						],
					},
				]),
			),
		]).expect(201);
		const importId = imported.body.id as string;
		const importedRow = (reference: string) =>
			importTables().transactions.findOneByOrFail({importId, entryReference: reference});
		const [early1, early2, margin, edge, shop, kiosk1, kiosk2, pharmacy, late, lateTwin] = await Promise.all(
			['1', '2', '3', '4', '5', '6', '7', '8', '10', '12'].map((n) => importedRow(`FILE-SWEEP-${n}`)),
		);
		const pocket = await importTables().transactions.findOneByOrFail({importId, amount: '-0.40000000'});
		const pocketTag = await createTag(agent, 'Example pocket');
		await editRow(agent, kiosk1.id, {category: 'SHOPPING', ownTransfer: 'MARKED'});
		await editRow(agent, kiosk2.id, {category: 'HEALTH'});
		await editRow(agent, pocket.id, {leftOutOfTotals: true, note: 'Example note', tagIds: [pocketTag.id]});
		await editRow(agent, pharmacy.id, {
			category: 'SHOPPING',
			ownTransfer: 'MARKED',
			leftOutOfTotals: true,
			tagIds: [pocketTag.id],
		});
		const [storedPharmacy, storedEdge] = await storeBankRowsBesideTwins(account.id, [
			{amount: '-40.00', bookingDate: '2026-03-21', valueDate: '2026-03-21'},
			{amount: '-9.50', bookingDate: '2026-03-11', valueDate: '2026-03-11'},
		]);
		await editRow(agent, storedPharmacy.id, {category: 'HEALTH'});
		const {body: tagged} = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: [storedPharmacy.id, storedEdge.id], tagId: pocketTag.id})
			.expect(200);
		const elsewhere = '00000000-0000-4000-8000-000000000001';
		await decideOnSeries(ownerId, [kiosk1.id, pocket.id, edge.id, elsewhere]);

		const delivered = [
			bookedPayment('provider-sweep-salary', '900.00', '2026-03-01', 'Example Employer', {
				creditDebitIndicator: 'CRDT',
			}),
			bookedPayment('provider-sweep-early', '12.00', '2026-03-04', 'Example Early'),
			bookedPayment('provider-sweep-shop', '25.00', '2026-03-15', 'Example Shop'),
			bookedPayment('provider-sweep-kiosk', '15.00', '2026-03-18', 'Example Kiosk'),
			bookedPayment('provider-sweep-pending', '7.00', '2026-03-26', 'Example Pending', {
				status: 'PDNG',
				entryReference: 'PROVIDER-SWEEP-PENDING',
			}),
		];
		const bank = await openDeliveringBank(account.connectionId);
		const openQuestions = async () =>
			(await doubtfulRowsOf(agent, importId)).map(({importedTransactionId}) => importedTransactionId);

		bank.deliver(account.id, delivered, {unparseableCount: 1});
		expect(await bank.sync()).toMatchObject({status: 'PARTIAL'});
		expect(await importTables().transactions.findOneByOrFail({id: shop.id})).toMatchObject({importId: null});
		expect((await openQuestions()).sort()).toEqual([early1.id, early2.id, kiosk1.id, kiosk2.id].sort());
		expect(await listedImport(agent, importId)).toMatchObject({rowsDoubtful: 4});
		const kioskQuestion = (await doubtfulRowsOf(agent, importId)).find(
			({importedTransactionId}) => importedTransactionId === kiosk2.id,
		)!;
		await resolveRow(agent, importId, kioskQuestion.id, {decision: 'new'}).expect(200);
		const before = await listedImport(agent, importId);
		expect(before).toMatchObject({rowsDoubtful: 3});

		delivered.push(bookedPayment('provider-sweep-late', '5.00', '2026-03-26', 'Example Late'));
		bank.deliver(account.id, delivered);
		await bank.makeNextSyncFetchAll(account.id);
		expect(await bank.sync()).toMatchObject({status: 'SUCCEEDED'});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			syncCoveredFrom: '2026-03-02',
		});
		const synced = (providerTransactionId: string) =>
			importTables().transactions.findOneByOrFail({bankAccountId: account.id, providerTransactionId});
		const kioskSynced = await synced('provider-sweep-kiosk');

		for (const removed of [edge, kiosk1, pharmacy, pocket]) {
			expect(await importTables().transactions.findOneBy({id: removed.id})).toBeNull();
		}
		for (const kept of [early1, early2, margin, late, lateTwin]) {
			expect(await importTables().transactions.findOneByOrFail({id: kept.id})).toMatchObject({importId});
		}
		expect(await importTables().transactions.findOneByOrFail({id: kiosk2.id})).toMatchObject({
			importId,
			category: 'HEALTH',
			categorySource: 'MANUAL',
		});
		expect(await importTables().transactions.findOneByOrFail({id: shop.id})).toMatchObject({
			importId: null,
			providerTransactionId: 'provider-sweep-shop',
		});
		expect(await importTables().transactions.findOneByOrFail({id: kioskSynced.id})).toMatchObject({
			category: 'SHOPPING',
			categorySource: 'MANUAL',
			ownTransferOverride: 'MARKED',
			leftOutOfTotals: false,
		});
		expect(await importTables().transactions.findOneByOrFail({id: storedPharmacy.id})).toMatchObject({
			category: 'HEALTH',
			categorySource: 'MANUAL',
			ownTransferOverride: 'MARKED',
			leftOutOfTotals: true,
		});
		await agent.post(undoPath(tagged.undoId)).expect(200, {restored: 1, skipped: 1});
		expect((await agent.get(`/bank-transactions/${storedPharmacy.id}`).expect(200)).body.tags).toEqual([pocketTag]);
		for (const decisions of [seriesHides(), seriesCancellations()])
			expect((await decisions.findOneByOrFail({accountId: ownerId})).transactionIds).toEqual([
				kioskSynced.id,
				storedEdge.id,
				elsewhere,
			]);
		expect(await importTables().transactions.findOneByOrFail({id: storedEdge.id})).toMatchObject({
			category: null,
			ownTransferOverride: null,
		});
		expect((await openQuestions()).sort()).toEqual([early1.id, early2.id].sort());
		expect(await listedImport(agent, importId)).toMatchObject({
			rowsDoubtful: 2,
			rowsAdded: before.rowsAdded - 4,
			rowsRemovedBySync: 4,
		});
		const removedRows = await neverSentRowsOf(agent, importId);
		expect(
			removedRows
				.map(({kind, row}) => [kind, row.bookingDate, row.amount, row.bankReference])
				.sort((left, right) => `${left[1]}${left[3]}`.localeCompare(`${right[1]}${right[3]}`)),
		).toEqual([
			['removed_by_sync', '2026-03-10', '-9.50', 'FILE-SWEEP-4'],
			['removed_by_sync', '2026-03-18', '-15.00', 'FILE-SWEEP-6'],
			['removed_by_sync', '2026-03-20', '-40.00', 'FILE-SWEEP-8'],
			['removed_by_sync', null, '-0.40', null],
		]);
		expect(removedRows.map(({row}) => row.bookingDate ?? row.valueDate)).toEqual([
			'2026-03-10',
			'2026-03-18',
			'2026-03-20',
			'2026-03-22',
		]);

		const unknownIds = (count: number) =>
			Array.from({length: count}, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`);
		await addNeverSentRows(agent, importId, unknownIds(501)).expect(400);
		await addNeverSentRows(agent, importId, unknownIds(500)).expect(404, refusal(404, 'row_not_found'));
		expect(await listedImport(agent, importId)).toMatchObject({rowsRemovedBySync: 4});

		const keptTag = await createTag(agent, 'Example kept');
		await agent.post(`/tags/${pocketTag.id}/merge`).set('Origin', ORIGIN).send({intoTagId: keptTag.id}).expect(200);

		const removedPharmacy = removedRows.find(({row}) => row.bankReference === 'FILE-SWEEP-8')!;
		const removedPocket = removedRows.find(({row}) => row.bankReference === null)!;
		const addedBack = await addNeverSentRows(agent, importId, [removedPharmacy.id, removedPocket.id]).expect(200);
		expect(addedBack.body).toMatchObject({rowsAdded: before.rowsAdded - 2, rowsRemovedBySync: 2});
		const pharmacyBack = await importTables().transactions.findOneByOrFail({
			importId,
			entryReference: 'FILE-SWEEP-8',
		});
		expect(pharmacyBack).toMatchObject({
			category: 'SHOPPING',
			categorySource: 'MANUAL',
			ownTransferOverride: 'MARKED',
			leftOutOfTotals: true,
		});
		const pocketBack = await importTables().transactions.findOneByOrFail({importId, amount: '-0.40000000'});
		expect(pocketBack).toMatchObject({bookingDate: '2026-03-22', leftOutOfTotals: true, note: 'Example note'});
		expect((await agent.get(`/bank-transactions/${pocketBack.id}`).expect(200)).body).toMatchObject({
			bookingDate: null,
			valueDate: '2026-03-22',
			tags: [keptTag],
		});
		expect((await neverSentRowsOf(agent, importId)).map(({row}) => row.bankReference)).toEqual([
			'FILE-SWEEP-4',
			'FILE-SWEEP-6',
		]);

		const later = await importFiles(agent, [
			Buffer.from(camt053([{entries: [entry('30.00', '2026-03-24', 'Example Gift', 'FILE-SWEEP-11')]}])),
		]).expect(201);
		expect(later.body).toMatchObject({rowsAdded: 0, rowsNotInBank: 1});
		const [gift] = await neverSentRowsOf(agent, later.body.id);
		await addNeverSentRows(agent, later.body.id, [gift.id]).expect(200);
		const giftAdded = await importTables().transactions.findOneByOrFail({importId: later.body.id});

		expect(await bank.sync()).toMatchObject({status: 'SUCCEEDED'});
		for (const added of [pharmacyBack, pocketBack, giftAdded, kiosk2]) {
			expect(await importTables().transactions.findOneByOrFail({id: added.id})).toMatchObject({
				importId: added.importId,
			});
		}
		expect(await listedImport(agent, importId)).toMatchObject({rowsRemovedBySync: 2});

		await removeImport(agent, importId);
		expect(await importTables().imports.findOneBy({id: importId})).toBeNull();
		expect(await importTables().doubtfulRows.countBy({importId})).toBe(0);
		expect(await importTables().transactions.countBy({importId})).toBe(0);
	});

	it('moves edits to rows of an earlier change while the owner saves another change to one of them, and both finish', async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const imported = await importFile(
			agent,
			Buffer.from(
				camt053([
					{
						entries: [
							{amount: '40.00', bookingDate: '2026-03-10', info: 'Example Pharmacy'},
							{amount: '9.50', bookingDate: '2026-03-20', info: 'Example Bakery'},
						],
					},
				]),
			),
		);
		const importedRows = await importTables().transactions.findBy({importId: imported.body.id});
		for (const {id} of importedRows) await editRow(agent, id, {note: 'Example note'});
		const [pharmacy, bakery] = await storeBankRowsBesideTwins(account.id, [
			{amount: '-40.00', bookingDate: '2026-03-11', valueDate: '2026-03-11'},
			{amount: '-9.50', bookingDate: '2026-03-21', valueDate: '2026-03-21'},
		]);
		const tag = await createTag(agent, 'Example trip');
		await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: [pharmacy.id], tagId: tag.id})
			.expect(200);
		const bank = await openDeliveringBank(account.connectionId);
		bank.deliver(account.id, [
			bookedPayment('provider-overlap-salary', '900.00', '2026-03-01', 'Example Employer', {
				creditDebitIndicator: 'CRDT',
			}),
			bookedPayment('provider-overlap-pending', '7.00', '2026-03-26', 'Example Pending', {status: 'PDNG'}),
		]);

		const dataSource = getApp().get(DataSource);
		const releaseBakery = await holdRow(dataSource, 'bank_transactions', bakery.id);
		try {
			const save = agent
				.patch('/bank-transactions/bulk-left-out-of-totals')
				.send({transactionIds: [bakery.id], leftOutOfTotals: true})
				.then((reply) => reply);
			await waitForLocks(dataSource, 1);
			const sync = bank.sync();
			await waitForLocks(dataSource, 2);
			await releaseBakery();

			expect((await save).status).toBe(200);
			expect(await sync).toMatchObject({status: 'SUCCEEDED'});
		} finally {
			await releaseBakery();
		}
		expect(await importTables().transactions.countBy({importId: imported.body.id})).toBe(0);
		expect(await importTables().transactions.findOneByOrFail({id: pharmacy.id})).toMatchObject({
			note: 'Example note',
		});
		expect(await importTables().transactions.findOneByOrFail({id: bakery.id})).toMatchObject({
			note: 'Example note',
			leftOutOfTotals: true,
		});
	});

	async function rowsOfAnotherBanksImport({deliversTwin}: {deliversTwin: boolean}) {
		const {agent} = await createOwner();
		const account = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const imported = await importFile(
			agent,
			Buffer.from(
				camt053([
					{
						entries: [
							{
								amount: '25.00',
								bookingDate: '2026-03-15',
								info: 'Example Shop',
								reference: 'FILE-RACE-1',
							},
							{amount: '3.00', bookingDate: '2026-03-20', info: 'Example Bakery'},
						],
					},
					{
						...ofOtherAccount([{amount: '-4.00', bookingDate: '2026-03-07'}]),
						opening: '54.00',
						closing: '50.00',
					},
				]),
			),
		);
		const importId: string = imported.body.id;
		const rows = await importTables().transactions.find({
			where: {importId, bankAccountId: account.id},
			order: {bookingDate: 'ASC'},
		});
		const fileAccount = (imported.body as BankImportSummary).accounts.find(({id}) => id !== account.id)!;
		const bankB = await addBankAccount(agent, {}, {bankName: 'Example Bank'});
		await moveToConnection(account.id, bankB.connectionId);
		const bank = await openDeliveringBank(bankB.connectionId);
		bank.deliver(account.id, [
			bookedPayment('provider-race-salary', '900.00', '2026-03-01', 'Example Employer', {
				creditDebitIndicator: 'CRDT',
			}),
			...(deliversTwin ? [bookedPayment('provider-race-bakery', '3.00', '2026-03-20', 'Example Bakery')] : []),
			bookedPayment('provider-race-pending', '7.00', '2026-03-26', 'Example Pending', {status: 'PDNG'}),
		]);
		return {
			importId,
			fileAccountId: fileAccount.id,
			shopId: rows[0].id,
			bakeryId: rows[1].id,
			syncBankB: bank.sync,
			removeBankA: () =>
				agent
					.delete(`/bank-connections/${account.connectionId}`)
					.send({confirmation: 'DELETE'})
					.then((reply) => reply),
		};
	}

	it("lets a sync take over and sweep rows of another bank's import while that bank is removed, the removal waiting for the sync", async () => {
		const {importId, shopId, bakeryId, syncBankB, removeBankA} = await rowsOfAnotherBanksImport({
			deliversTwin: true,
		});
		const releaseSweep = await holdRow(getApp().get(DataSource), 'bank_imports', importId);
		try {
			const sync = syncBankB();
			await waitForLocks(getApp().get(DataSource), 1);
			await getApp()
				.get(DataSource)
				.query(`SELECT 1 FROM "bank_transactions" WHERE "id" = $1 FOR UPDATE NOWAIT`, [bakeryId]);
			const removal = removeBankA();
			await waitForLocks(getApp().get(DataSource), 2);
			await releaseSweep();

			expect(await sync).toMatchObject({status: 'SUCCEEDED'});
			expect((await removal).status).toBe(204);
		} finally {
			await releaseSweep();
		}
		expect(await importTables().transactions.findOneBy({id: shopId})).toBeNull();
		expect(await importTables().transactions.findOneByOrFail({id: bakeryId})).toMatchObject({
			importId: null,
			providerTransactionId: 'provider-race-bakery',
		});
		expect(await importTables().imports.countBy({id: importId})).toBe(0);
		expect(await importTables().doubtfulRows.countBy({importId})).toBe(0);
	});

	it("lets a sync that reaches a row of another bank's import while that bank is being removed wait for the removal, and keep the rows the import left", async () => {
		const {importId, fileAccountId, shopId, bakeryId, syncBankB, removeBankA} = await rowsOfAnotherBanksImport({
			deliversTwin: false,
		});
		const releaseRemoval = await holdRow(getApp().get(DataSource), 'bank_accounts', fileAccountId);
		try {
			const removal = removeBankA();
			await waitForLocks(getApp().get(DataSource), 1);
			const sync = syncBankB();
			await waitForLocks(getApp().get(DataSource), 2);
			await releaseRemoval();

			expect((await removal).status).toBe(204);
			expect(await sync).toMatchObject({status: 'SUCCEEDED'});
		} finally {
			await releaseRemoval();
		}
		expect(await importTables().imports.countBy({id: importId})).toBe(0);
		for (const id of [shopId, bakeryId])
			expect(await importTables().transactions.findOneByOrFail({id})).toMatchObject({importId: null});
	});

	it('keeps an imported row on a final day while the categorization job holds back its takeover', async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const {body: imported} = await importFile(
			agent,
			Buffer.from(
				camt053([
					{
						entries: [
							{amount: '25.00', bookingDate: '2026-03-15', info: 'Example Shop'},
							{amount: '3.00', bookingDate: '2026-03-16', info: 'Example Bakery'},
						],
					},
				]),
			),
		);
		const importId: string = imported.id;
		const [held, neverSent] = await importTables().transactions.find({
			where: {importId},
			order: {bookingDate: 'ASC'},
		});
		await importTables().transactions.update({id: held.id}, {categoryStatus: 'PROCESSING'});
		const bank = await openDeliveringBank(account.connectionId);
		bank.deliver(account.id, [
			bookedPayment('provider-final-salary', '900.00', '2026-03-01', 'Example Employer', {
				creditDebitIndicator: 'CRDT',
			}),
			bookedPayment('provider-final-shop', '25.00', '2026-03-15', 'Example Shop'),
			bookedPayment('provider-final-pending', '7.00', '2026-03-26', 'Example Pending', {status: 'PDNG'}),
		]);

		expect(await bank.sync()).toMatchObject({status: 'SUCCEEDED'});

		expect(await importTables().transactions.findOneBy({id: neverSent.id})).toBeNull();
		expect(await importTables().transactions.findOneByOrFail({id: held.id})).toMatchObject({importId});
	});
});
