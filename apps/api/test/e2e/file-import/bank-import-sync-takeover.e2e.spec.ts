import {DataSource, In, Repository} from 'typeorm';

import {BankTransaction} from '@modules/banking/bank-transaction.entity';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {debit, importStatement} from '../../utils/account-join';
import {
	addBankAccount,
	createTag,
	doubtfulRowsOf,
	editRow,
	importTables,
	listedImport,
	removeImport,
	resolveRow,
} from '../../utils/bank-import-data';
import {bookedPayment, openDeliveringBank} from '../../utils/bank-sync-utils';
import {undoPath} from '../../utils/correction-undo-utils';
import {importFiles} from '../../utils/import-utils';
import {createOwner, storeBankData} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {LIST} from '../../utils/report-utils';
import {holdRow, lockWaits, waitFor, waitForLocks} from '../../utils/wait-utils';

enableFileImportE2e();

describe('Bank sync over imported rows', () => {
	jest.setTimeout(60_000);

	const holdAsCategorizationJob = (id: string) =>
		importTables().transactions.update({id}, {categoryStatus: 'PROCESSING'});

	const finishAsCategorizationJob = (id: string) =>
		importTables().transactions.update({id}, {categoryStatus: 'COMPLETED'});

	const turnIntoIdenticalImportedRow = (id: string, importId: string) =>
		importTables().transactions.update({id}, {importId, transactionStatus: 'BOOK', providerTransactionId: null});

	it('lets a sync take over imported twins of rows it delivers, asks about the rest under their import outside its coverage, and removing the import leaves what sync took over', async () => {
		const {agent} = await createOwner();
		const {
			connectionId,
			bankAccounts: [account, plainAccount],
		} = await storeBankData(agent, {
			accounts: [
				{iban: EXAMPLE_IBAN},
				{iban: OTHER_EXAMPLE_IBAN, transactions: [{amount: '-60.00', bookingDate: '2026-03-21'}]},
			],
		});
		const imported = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							{
								amount: '25.00',
								bookingDate: '2026-03-20',
								reference: 'FILE-ADOPT-1',
								info: 'Example Shop',
							},
							{
								amount: '40.00',
								bookingDate: '2026-03-21',
								reference: 'FILE-ADOPT-2',
								info: 'Example Cafe',
							},
							{
								amount: '15.00',
								bookingDate: '2026-03-21',
								reference: 'FILE-ADOPT-3',
								info: 'Example Kiosk',
							},
							{
								amount: '15.00',
								bookingDate: '2026-03-21',
								reference: 'FILE-ADOPT-4',
								info: 'Example Kiosk',
							},
							{
								amount: '50.00',
								bookingDate: '2026-03-22',
								reference: 'FILE-ADOPT-5',
								info: 'Example Garage',
							},
							{
								amount: '70.00',
								bookingDate: '2026-03-23',
								reference: 'FILE-ADOPT-6',
								info: 'Example Florist',
							},
							{
								amount: '8.00',
								bookingDate: '2026-03-24',
								reference: 'FILE-ADOPT-7',
								info: 'Example Tea House',
							},
							{
								amount: '8.00',
								bookingDate: '2026-03-24',
								reference: 'FILE-ADOPT-8',
								info: 'Example Coffee Bar',
							},
							{
								amount: '33.00',
								bookingDate: '2026-03-25',
								info: 'Example Pharmacy',
							},
						],
					},
				]),
			),
		]).expect(201);
		const importedRow = (reference: string) =>
			importTables().transactions.findOneByOrFail({importId: imported.body.id, entryReference: reference});
		const twin = await importedRow('FILE-ADOPT-1');
		expect(twin.statementNumbering).toBe('camt053');
		const kept = await importedRow('FILE-ADOPT-2');
		const lookAlikes = [await importedRow('FILE-ADOPT-3'), await importedRow('FILE-ADOPT-4')];
		const held = await importedRow('FILE-ADOPT-5');
		const otherPayment = await importedRow('FILE-ADOPT-6');
		const teaHouse = await importedRow('FILE-ADOPT-7');
		const coffeeBar = await importedRow('FILE-ADOPT-8');
		const pharmacy = await importTables().transactions.findOneByOrFail({
			importId: imported.body.id,
			amount: '-33.00000000',
		});
		await editRow(agent, twin.id, {category: 'GROCERIES'});
		await holdAsCategorizationJob(held.id);
		const delivered = [
			bookedPayment('provider-adopt-1', '25.00', '2026-03-20', 'Example Shop', {transactionDate: '2026-03-19'}),
			bookedPayment('provider-new-1', '3.00', '2026-03-22', 'Example Bakery'),
			bookedPayment('provider-look-alike-1', '15.00', '2026-03-21', 'Example Kiosk', {
				transactionDate: '2026-03-20',
			}),
			bookedPayment('provider-held-1', '50.00', '2026-03-22', 'Example Garage', {transactionDate: '2026-03-21'}),
			bookedPayment('provider-other-reference-1', '70.00', '2026-03-23', 'Example Florist', {
				entryReference: 'PROVIDER-REF-6',
			}),
			bookedPayment('provider-group-1', '8.00', '2026-03-24', 'Example Coffee Bar Amsterdam', {
				transactionDate: '2026-03-23',
			}),
			bookedPayment('provider-group-2', '8.00', '2026-03-24', 'Example Tea House Amsterdam', {
				transactionDate: '2026-03-23',
			}),
			bookedPayment('provider-group-3', '8.00', '2026-03-25', 'Example Juice Bar'),
			bookedPayment('provider-pending-1', '33.00', '2026-03-25', 'Example Pharmacy', {
				entryReference: 'PROVIDER-REF-9',
				status: 'PDNG',
				bookingDateFilled: true,
				valueDateFilled: true,
			}),
		];
		const bank = await openDeliveringBank(connectionId);
		bank.deliver(account.id, delivered, {unparseableCount: 1});
		bank.deliver(plainAccount.id, [bookedPayment('provider-plain-1', '60.00', '2026-03-23', 'Example Market')]);

		expect(await bank.sync()).toEqual({status: 'PARTIAL', rowsAdded: 6});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			syncCoveredFrom: null,
			syncCoveredThrough: null,
		});
		const adopted = await importTables().transactions.findOneByOrFail({id: twin.id});
		expect(adopted).toMatchObject({
			importId: null,
			statementNumbering: null,
			providerTransactionId: 'provider-adopt-1',
			transactionDate: '2026-03-19',
			bookingDate: '2026-03-20',
			amount: '-25.00000000',
			category: 'GROCERIES',
			categorySource: 'MANUAL',
		});
		expect(adopted.stableIdentityKey).not.toBe(twin.stableIdentityKey);
		const ownRows = (
			await agent
				.get(LIST)
				.query({filter: {bankImportId: imported.body.id}})
				.expect(200)
		).body;
		const stillImported = await importTables().transactions.findBy({importId: imported.body.id});
		expect(ownRows.transactions.map(({id}: {id: string}) => id).sort()).toEqual(
			stillImported.map(({id}) => id).sort(),
		);
		expect(ownRows.total).toBeLessThan((await listedImport(agent, imported.body.id)).rowsAdded);
		const synced = (providerTransactionId: string) =>
			importTables().transactions.findOneByOrFail({bankAccountId: account.id, providerTransactionId});
		expect(
			await importTables().transactions.countBy({
				importId: imported.body.id,
				id: In(lookAlikes.map(({id}) => id)),
			}),
		).toBe(2);
		const lookAlikeSynced = await synced('provider-look-alike-1');
		expect(await importTables().transactions.findOneByOrFail({id: coffeeBar.id})).toMatchObject({
			importId: null,
			providerTransactionId: 'provider-group-1',
		});
		expect(await importTables().transactions.findOneByOrFail({id: teaHouse.id})).toMatchObject({
			importId: null,
			providerTransactionId: 'provider-group-2',
		});
		const pendingSynced = await synced('provider-pending-1');
		expect(await importTables().transactions.findOneByOrFail({id: pharmacy.id})).toMatchObject({
			importId: imported.body.id,
		});
		expect(await importTables().transactions.findOneByOrFail({id: held.id})).toMatchObject({
			importId: imported.body.id,
			providerTransactionId: null,
		});
		expect(await importTables().transactions.findOneByOrFail({id: otherPayment.id})).toMatchObject({
			importId: imported.body.id,
			providerTransactionId: null,
			entryReference: 'FILE-ADOPT-6',
		});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(14);
		expect(await importTables().transactions.countBy({bankAccountId: plainAccount.id})).toBe(2);
		expect(await importTables().transactions.findOneByOrFail({id: plainAccount.transactionIds[0]})).toMatchObject({
			providerTransactionId: null,
			bookingDate: '2026-03-21',
			amount: '-60.00000000',
		});
		const otherReferenceSynced = await synced('provider-other-reference-1');
		const questions = async () =>
			(await doubtfulRowsOf(agent, imported.body.id)).map(({id, importedTransactionId, row, candidates}) => ({
				id,
				importedTransactionId,
				amount: row.amount,
				bankReference: row.bankReference,
				candidates: candidates.map((candidate) => candidate.id),
			}));
		expect(await questions()).toEqual(
			expect.arrayContaining([
				{
					id: expect.any(String),
					importedTransactionId: lookAlikes[0].id,
					amount: '-15.00',
					bankReference: 'FILE-ADOPT-3',
					candidates: [lookAlikeSynced.id],
				},
				{
					id: expect.any(String),
					importedTransactionId: lookAlikes[1].id,
					amount: '-15.00',
					bankReference: 'FILE-ADOPT-4',
					candidates: [lookAlikeSynced.id],
				},
				{
					id: expect.any(String),
					importedTransactionId: otherPayment.id,
					amount: '-70.00',
					bankReference: 'FILE-ADOPT-6',
					candidates: [otherReferenceSynced.id],
				},
			]),
		);
		expect(await questions()).toHaveLength(3);
		expect(await listedImport(agent, imported.body.id)).toMatchObject({rowsDoubtful: 3});

		await finishAsCategorizationJob(held.id);
		const pendingIndex = delivered.findIndex(
			({providerTransactionId}) => providerTransactionId === 'provider-pending-1',
		);
		delivered[pendingIndex] = {
			...delivered[pendingIndex],
			status: 'BOOK',
			bookingDate: '2026-03-26',
			valueDate: '2026-03-26',
		};
		delivered.push(
			bookedPayment('provider-late-1', '70.00', '2026-03-23', 'Example Florist', {transactionDate: '2026-03-22'}),
		);
		delivered.push(
			bookedPayment('provider-late-2', '15.00', '2026-03-21', 'Example Kiosk', {transactionDate: '2026-03-19'}),
		);
		expect(await bank.sync()).toEqual({status: 'PARTIAL', rowsAdded: 1});
		const lateLookAlike = await synced('provider-late-2');
		expect(await importTables().transactions.findOneByOrFail({id: held.id})).toMatchObject({
			importId: null,
			providerTransactionId: 'provider-held-1',
		});
		expect(await importTables().transactions.findOneByOrFail({id: pendingSynced.id})).toMatchObject({
			providerTransactionId: 'provider-pending-1',
			transactionStatus: 'BOOK',
		});
		expect(await importTables().transactions.findOneByOrFail({id: otherPayment.id})).toMatchObject({
			importId: null,
			providerTransactionId: 'provider-late-1',
		});
		const asked = await questions();
		expect(asked.map(({importedTransactionId, candidates}) => [importedTransactionId, candidates])).toEqual(
			expect.arrayContaining([
				[lookAlikes[0].id, expect.arrayContaining([lookAlikeSynced.id, lateLookAlike.id])],
				[lookAlikes[1].id, expect.arrayContaining([lookAlikeSynced.id, lateLookAlike.id])],
				[pharmacy.id, [pendingSynced.id]],
			]),
		);
		expect(asked).toHaveLength(3);
		expect(await listedImport(agent, imported.body.id)).toMatchObject({rowsDoubtful: 3});

		const question = (importedTransactionId: string) =>
			asked.find((item) => item.importedTransactionId === importedTransactionId)!;
		const resolve = (importedTransactionId: string, body: object) =>
			resolveRow(agent, imported.body.id, question(importedTransactionId).id, body);
		const trip = await createTag(agent, 'Example trip');
		await editRow(agent, lookAlikes[0].id, {
			category: 'SHOPPING',
			ownTransfer: 'MARKED',
			leftOutOfTotals: true,
			note: 'Example note',
			tagIds: [trip.id],
		});
		await editRow(agent, pharmacy.id, {category: 'SHOPPING', ownTransfer: 'MARKED'});
		const before = await importTables().imports.findOneByOrFail({id: imported.body.id});
		await resolve(lookAlikes[0].id, {decision: 'duplicate', transactionId: pendingSynced.id}).expect(400);
		const readImported = Repository.prototype.findOne;
		let edit: Promise<{affected?: number}> | undefined;
		const editing = jest.spyOn(Repository.prototype, 'findOne').mockImplementation(async function (
			this: Repository<BankTransaction>,
			options,
		) {
			const found = await readImported.call(this, options);
			if (!edit && (found as BankTransaction | null)?.id === lookAlikes[0].id) {
				edit = importTables().transactions.update({id: lookAlikes[0].id}, {category: 'GROCERIES'});
				await waitFor(
					() => lockWaits(getApp().get(DataSource)),
					(waiting) => waiting > 0,
				);
			}
			return found;
		});
		let same: Awaited<ReturnType<typeof resolve>>;
		try {
			same = await resolve(lookAlikes[0].id, {
				decision: 'duplicate',
				transactionId: lookAlikeSynced.id,
			}).expect(200);
		} finally {
			editing.mockRestore();
		}
		expect((await edit)?.affected).toBe(0);
		expect(same.body).toMatchObject({
			rowsAdded: before.rowsAdded - 1,
			rowsAlreadyPresent: before.rowsAlreadyPresent + 1,
			rowsDoubtful: 2,
		});
		expect(await importTables().transactions.findOneBy({id: lookAlikes[0].id})).toBeNull();
		expect(await importTables().transactions.findOneByOrFail({id: lookAlikeSynced.id})).toMatchObject({
			category: 'SHOPPING',
			categorySource: 'MANUAL',
			ownTransferOverride: 'MARKED',
			leftOutOfTotals: true,
			note: 'Example note',
		});
		expect((await agent.get(`/bank-transactions/${lookAlikeSynced.id}`).expect(200)).body.tags).toEqual([trip]);
		const different = await resolve(lookAlikes[1].id, {decision: 'new'}).expect(200);
		expect(different.body).toMatchObject({
			rowsAdded: before.rowsAdded - 1,
			rowsAlreadyPresent: before.rowsAlreadyPresent + 1,
			rowsDoubtful: 1,
		});
		expect(await importTables().transactions.findOneByOrFail({id: lookAlikes[1].id})).toMatchObject({
			importId: imported.body.id,
		});
		const read = Repository.prototype.findOne;
		const racing = jest.spyOn(Repository.prototype, 'findOne').mockImplementation(async function (
			this: Repository<BankTransaction>,
			options,
		) {
			const found = await read.call(this, options);
			if ((found as BankTransaction | null)?.id === pendingSynced.id) {
				await importTables().transactions.update(
					{id: pendingSynced.id},
					{
						category: 'HEALTH',
						categorySource: 'MANUAL',
						categoryStatus: 'COMPLETED',
						ownTransferOverride: 'UNMARKED',
					},
				);
			}
			return found;
		});
		try {
			await resolve(pharmacy.id, {decision: 'duplicate', transactionId: pendingSynced.id}).expect(200);
		} finally {
			racing.mockRestore();
		}
		expect(await importTables().transactions.findOneBy({id: pharmacy.id})).toBeNull();
		expect(await importTables().transactions.findOneByOrFail({id: pendingSynced.id})).toMatchObject({
			category: 'HEALTH',
			categorySource: 'MANUAL',
			ownTransferOverride: 'UNMARKED',
		});
		await resolve(pharmacy.id, {decision: 'new'}).expect(409, refusal(409, 'row_answered'));
		expect(await questions()).toEqual([]);

		await removeImport(agent, imported.body.id);

		expect(await importTables().transactions.findOneBy({id: kept.id})).toBeNull();
		expect(await importTables().transactions.findOneBy({id: lookAlikes[1].id})).toBeNull();
		const left = await importTables().transactions.find({where: {bankAccountId: account.id}});
		expect(Object.fromEntries(left.map(({id, providerTransactionId}) => [providerTransactionId, id]))).toEqual({
			'provider-late-1': otherPayment.id,
			'provider-other-reference-1': expect.any(String),
			'provider-held-1': held.id,
			'provider-pending-1': expect.any(String),
			'provider-adopt-1': twin.id,
			'provider-look-alike-1': expect.any(String),
			'provider-group-1': coffeeBar.id,
			'provider-group-2': teaHouse.id,
			'provider-new-1': expect.any(String),
			'provider-late-2': expect.any(String),
			'provider-group-3': expect.any(String),
		});
		expect(left).toHaveLength(11);
	});

	async function askedAboutImportedRow() {
		const {id: ownerId, agent} = await createOwner();
		const account = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const {importId} = await importStatement(agent, [
			{iban: EXAMPLE_IBAN, entries: [debit('70.00', '2026-03-23', 'Example Florist', 'FILE-SAME-1')]},
		]);
		const bank = await openDeliveringBank(account.connectionId);
		bank.deliver(
			account.id,
			[
				bookedPayment('provider-same-1', '70.00', '2026-03-23', 'Example Florist', {
					entryReference: 'PROVIDER-SAME-1',
				}),
			],
			{unparseableCount: 1},
		);
		await bank.sync();
		const [question] = await doubtfulRowsOf(agent, importId);
		const syncedId = question.candidates[0].id;
		return {
			ownerId,
			agent,
			importId,
			importedId: question.importedTransactionId!,
			syncedId,
			answerSame: () =>
				resolveRow(agent, importId, question.id, {decision: 'duplicate', transactionId: syncedId}).then(
					(reply) => reply,
				),
		};
	}

	it.each(['tag', 'tag and note', 'category', 'left-out mark'] as const)(
		"leaves the bank's row alone when the owner undoes an earlier change to it after answering that it is the same as an imported row with a %s of its own",
		async (edited) => {
			const {agent, importedId, syncedId, answerSame} = await askedAboutImportedRow();
			const trip = await createTag(agent, 'Example trip');
			const transactionIds = [syncedId];
			const tagSynced = () => agent.patch('/bank-transactions/bulk-tag').send({transactionIds, tagId: trip.id});
			const {edits, change, kept} = {
				tag: {edits: {tagIds: [trip.id]}, change: tagSynced, kept: {tags: [trip]}},
				'tag and note': {
					edits: {tagIds: [trip.id], note: 'Example note'},
					change: tagSynced,
					kept: {tags: [trip], note: 'Example note'},
				},
				category: {
					edits: {category: 'SHOPPING' as const},
					change: () =>
						agent
							.patch('/bank-transactions/bulk-category')
							.send({transactionIds, category: 'TRAVEL', scope: 'SELECTED'}),
					kept: {category: 'TRAVEL'},
				},
				'left-out mark': {
					edits: {leftOutOfTotals: true},
					change: () =>
						agent
							.patch('/bank-transactions/bulk-left-out-of-totals')
							.send({transactionIds, leftOutOfTotals: true}),
					kept: {leftOutOfTotals: true},
				},
			}[edited];
			await editRow(agent, importedId, edits);
			const {body: saved} = await change().expect(200);
			expect((await answerSame()).status).toBe(200);

			await agent.post(undoPath(saved.undoId)).expect(200, {restored: 0, skipped: 1});

			expect((await agent.get(`/bank-transactions/${syncedId}`).expect(200)).body).toMatchObject(kept);
		},
	);

	it('answers a question about an imported row once a correction in progress commits, holding nothing the correction may need meanwhile', async () => {
		const {ownerId, importId, importedId, syncedId, answerSame} = await askedAboutImportedRow();
		const dataSource = getApp().get(DataSource);
		const releaseCorrection = await holdRow(dataSource, 'accounts', ownerId);
		try {
			const answer = answerSame();
			await waitForLocks(dataSource, 1);
			expect(await importTables().transactions.findOneBy({id: importedId})).not.toBeNull();
			await dataSource.transaction(async (manager) => {
				await manager.query(`SELECT 1 FROM "bank_imports" WHERE "id" = $1 FOR UPDATE NOWAIT`, [importId]);
				await manager.query(`SELECT 1 FROM "bank_transactions" WHERE "id" = ANY($1) FOR UPDATE NOWAIT`, [
					[importedId, syncedId],
				]);
			});
			await releaseCorrection();

			expect((await answer).status).toBe(200);
		} finally {
			await releaseCorrection();
		}
		expect(await importTables().transactions.findOneBy({id: importedId})).toBeNull();
	});

	it('never lets a pending sync row take over an imported row, not even one equal to it in every identity field', async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const imported = await importFiles(agent, [
			Buffer.from(camt053([{entries: [{amount: '1.00', bookingDate: '2026-05-01', info: 'Example Shop'}]}])),
		]).expect(201);
		const bank = await openDeliveringBank(account.connectionId);
		bank.deliver(account.id, [
			bookedPayment('provider-pending-equal', '44.00', '2026-05-04', 'Example Bakery', {
				entryReference: 'PROVIDER-PENDING-EQUAL',
				status: 'PDNG',
			}),
		]);

		expect(await bank.sync()).toEqual({status: 'SUCCEEDED', rowsAdded: 1});
		const stored = await importTables().transactions.findOneByOrFail({
			providerTransactionId: 'provider-pending-equal',
		});
		await turnIntoIdenticalImportedRow(stored.id, imported.body.id);

		expect(await bank.sync()).toEqual({status: 'SUCCEEDED', rowsAdded: 1});
		expect(await importTables().transactions.findOneByOrFail({id: stored.id})).toMatchObject({
			importId: imported.body.id,
			transactionStatus: 'BOOK',
			providerTransactionId: null,
		});
		expect(
			await importTables().transactions.findOneByOrFail({providerTransactionId: 'provider-pending-equal'}),
		).toMatchObject({transactionStatus: 'PDNG', importId: null});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(3);

		const storedPending = await importTables().transactions.findOneByOrFail({
			providerTransactionId: 'provider-pending-equal',
		});
		await turnIntoIdenticalImportedRow(storedPending.id, imported.body.id);

		expect(await bank.sync()).toEqual({status: 'SUCCEEDED', rowsAdded: 1});
		for (const id of [stored.id, storedPending.id])
			expect(await importTables().transactions.findOneByOrFail({id})).toMatchObject({
				importId: imported.body.id,
				transactionStatus: 'BOOK',
				providerTransactionId: null,
			});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(4);
	});

	it('finishes a takeover the categorization job held back into the same imported row, keeps its question until then, and takes a look-alike imported meanwhile for another payment', async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(agent, {iban: EXAMPLE_IBAN, currency: 'USD'});
		await agent.put('/reporting-currency').send({currency: 'EUR'}).expect(200);
		const day = '2026-03-22';
		const importEntries = (...entries: ReturnType<typeof debit>[]) =>
			importStatement(agent, [{iban: EXAMPLE_IBAN, currency: 'USD', entries}]);
		const {importId} = await importEntries(
			debit('50.00', day, 'Example Garage', 'FILE-HELD-1'),
			debit('80.00', day, 'Example Market', 'FILE-HELD-2'),
		);
		const [held, market] = await Promise.all(
			['FILE-HELD-1', 'FILE-HELD-2'].map((entryReference) =>
				importTables().transactions.findOneByOrFail({importId, entryReference}),
			),
		);
		const payment = (id: string, description: string, transactionDate: string, entryReference?: string) =>
			bookedPayment(id, '50.00', day, description, {currency: 'USD', transactionDate, entryReference});
		const pending = {
			...payment('provider-pending', 'Example Market', day, 'PROVIDER-PENDING'),
			amount: '80.00',
			status: 'PDNG',
		};
		const delivered = [pending, payment('provider-other', 'Example Florist', '2026-03-18', 'PROVIDER-OTHER')];
		const bank = await openDeliveringBank(account.connectionId);
		const sync = () => {
			bank.deliver(account.id, delivered, {unparseableCount: 1});
			return bank.sync();
		};
		expect(await sync()).toEqual({status: 'PARTIAL', rowsAdded: 2});
		expect(await doubtfulRowsOf(agent, importId)).toHaveLength(1);

		await holdAsCategorizationJob(held.id);
		delivered.push(payment('provider-held', 'Example Car Wash Exampletown', '2026-03-21'));
		expect(await sync()).toEqual({status: 'PARTIAL', rowsAdded: 0});
		expect(await importTables().transactions.findOneByOrFail({id: held.id})).toMatchObject({
			importId,
			description: held.description,
		});
		expect(await doubtfulRowsOf(agent, importId)).toHaveLength(1);

		const later = await importEntries(debit('50.00', day, 'Example Car Wash', 'FILE-HELD-3'));
		const [question] = await doubtfulRowsOf(agent, later.importId);
		await resolveRow(agent, later.importId, question.id, {decision: 'new'}).expect(200);
		const lookAlike = await importTables().transactions.findOneByOrFail({importId: later.importId});
		await finishAsCategorizationJob(held.id);
		await finishAsCategorizationJob(lookAlike.id);
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the conversion job is off in tests, so its result is set here.
		await importTables().transactions.update(
			{id: lookAlike.id},
			{amountInBaseCurrency: '-45.00', baseAmountMethod: 'ECB', baseAmountRateDate: day},
		);
		delivered[0] = {...pending, status: 'BOOK'};
		delivered.push(payment('provider-look-alike', 'Example Garage Exampletown', '2026-03-20'), {
			...payment('provider-market', 'Example Market', '2026-03-20'),
			amount: '80.00',
		});

		expect(await sync()).toEqual({status: 'PARTIAL', rowsAdded: 0});
		const taken = {importId: null, statementNumbering: null, categoryStatus: 'SKIPPED'};
		expect(await importTables().transactions.findOneByOrFail({id: held.id})).toMatchObject({
			...taken,
			providerTransactionId: 'provider-held',
		});
		expect(await importTables().transactions.findOneByOrFail({id: lookAlike.id})).toMatchObject({
			...taken,
			providerTransactionId: 'provider-look-alike',
			amountInBaseCurrency: null,
			baseAmountMethod: null,
		});
		expect(await importTables().transactions.findOneByOrFail({id: market.id})).toMatchObject({
			importId: null,
			providerTransactionId: 'provider-market',
		});
		expect(await importTables().doubtfulRows.countBy({importId})).toBe(0);
		expect(await doubtfulRowsOf(agent, later.importId)).toEqual([]);
	});

	it("lets a sync take over imported rows by date when the bank's references are never the file's", async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(agent, {iban: EXAMPLE_IBAN});
		const payments = Array.from({length: 21}, (_, day) => ({
			amount: `${201 + day}.00`,
			bookingDate: `2026-04-${String(day + 1).padStart(2, '0')}`,
		}));
		const imported = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						entries: payments.map(({amount, bookingDate}, day) => ({
							amount,
							bookingDate,
							reference: `FILE-FB-${day}`,
							info: 'Example Shop',
						})),
					},
				]),
			),
		]).expect(201);
		const bank = await openDeliveringBank(account.connectionId);
		bank.deliver(
			account.id,
			payments.map(({amount, bookingDate}, day) =>
				bookedPayment(`provider-fb-${day}`, amount, bookingDate, 'Example Shop', {
					entryReference: `PROVIDER-FB-${day}`,
				}),
			),
		);

		expect(await bank.sync()).toEqual({status: 'SUCCEEDED', rowsAdded: 0});

		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(21);
		expect(await importTables().transactions.countBy({importId: imported.body.id})).toBe(0);
		expect(await importTables().doubtfulRows.countBy({importId: imported.body.id})).toBe(0);
	});
});
