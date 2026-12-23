import {
	BANK_IMPORT_REQUEST_ERROR_MESSAGES,
	type BankImportDecidedRow,
	type BankImportList,
	type BankImportNeverSentRow,
	type BankImportSummary,
	type TestBankAccountInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In, IsNull} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {lockReportingCurrencyForChange} from '@modules/banking/amount-conversion/reporting-currency';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankAccountBalance} from '@modules/banking/sync/bank-account-balance.entity';

import {type CamtEntry, EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {expectInvalidField} from '../../utils/auth-utils';
import {
	addBankAccount,
	addNeverSentRows,
	balanceFields,
	doubtfulRowsOf,
	fileConnection,
	importTables,
	neverSentRowsOf,
	removeImport,
	resolveRow,
	setBalance,
	setProviderFields,
	setSyncCoverage,
} from '../../utils/bank-import-data';
import {EXAMPLE_IBAN_HASH, NONREF_CAMT, TYPE_CODE_MT940} from '../../utils/bank-import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {waitForLocks} from '../../utils/wait-utils';

enableFileImportE2e();

describe('Bank import duplicates', () => {
	jest.setTimeout(60_000);

	it('matches rows by reference, balance and date against a synced account, holds the doubtful ones until the owner answers, and removing the import deletes only what it added', async () => {
		const {id: ownerId, agent} = await createOwner();
		const account = await addBankAccount(agent, {
			iban: EXAMPLE_IBAN,
			balance: '470.00',
			transactions: [
				{
					amount: '-20.00',
					bookingDate: '2026-03-11',
					transactionDate: '2026-03-10',
					entryReference: 'BANK-REF-1',
				},
				{
					amount: '-30.00',
					bookingDate: '2026-03-12',
					balanceAfterAmount: '470.00',
					balanceAfterCurrency: 'EUR',
				},
				{amount: '-5.00', bookingDate: '2026-03-10'},
				{amount: '-7.00', bookingDate: '2026-03-13'},
				{amount: '-11.00', bookingDate: '2026-03-08'},
				{amount: '-11.00', bookingDate: '2026-03-12'},
				{amount: '-13.00', bookingDate: '2026-03-09'},
				{amount: '-13.00', bookingDate: '2026-03-11'},
				{amount: '-17.00', bookingDate: '2026-03-12', entryReference: 'BANK-REF-8'},
			],
		});
		const sameDay = account.transactionIds[2];
		const [earlierEleven, laterEleven, earlierThirteen, laterThirteen] = account.transactionIds.slice(4, 8);
		const doubtfulCandidates = [laterEleven, earlierEleven, laterThirteen, earlierThirteen];
		const otherReference = account.transactionIds[8];
		const storedBalances = () =>
			getApp().get(DataSource).getRepository(BankAccountBalance).findBy({bankAccountId: account.id});
		const stored = () =>
			importTables().transactions.find({where: {id: In(account.transactionIds)}, order: {id: 'ASC'}});
		const storedBefore = await stored();
		const storedById = new Map(storedBefore.map((row) => [row.id, row]));
		const connectionBefore = await importTables().connections.findOneByOrFail({id: account.connectionId});
		const balancesBefore = await storedBalances();
		const accountBefore = await importTables().bankAccounts.findOneByOrFail({id: account.id});
		const statement = Buffer.from(
			camt053([
				{
					sequence: '1',
					entries: [
						entry('20.00', '2026-03-10', 'BANK-REF-1'),
						entry('5.00', '2026-03-10', 'FILE-REF-3'),
						entry('5.00', '2026-03-10', 'FILE-REF-3B'),
						entry('7.00', '2026-03-11', 'FILE-REF-4'),
						entry('9.00', '2026-03-10', 'FILE-REF-5'),
						entry('11.00', '2026-03-10', 'FILE-REF-6'),
						entry('13.00', '2026-03-10', 'FILE-REF-7'),
						entry('17.00', '2026-03-10', 'FILE-REF-8'),
					],
				},
				{
					sequence: '2',
					opening: '500.00',
					closing: '470.00',
					entries: [{...entry('30.00', '2026-03-09', 'FILE-REF-2'), valueDate: '2026-03-12'}],
				},
			]),
		);

		const imported = await importFile(agent, statement);

		expect(imported.body).toMatchObject({
			rowsParsed: 9,
			rowsAdded: 2,
			rowsAlreadyPresent: 4,
			rowsMatchedByReference: 1,
			rowsMatchedByBalance: 1,
			rowsMatchedByDate: 2,
			rowsDoubtful: 3,
			accounts: [
				{id: account.id, name: 'Main account', currency: 'EUR', created: false, removedWithImport: false},
			],
			accountsWithoutBalance: [],
		} satisfies Partial<BankImportSummary>);
		const added = await importTables().transactions.find({
			where: {importId: imported.body.id},
			order: {entryReference: 'ASC'},
		});
		expect(added.map(({entryReference, amount}) => [entryReference, amount])).toEqual([
			['FILE-REF-3B', '-5.00000000'],
			['FILE-REF-5', '-9.00000000'],
		]);
		expect(added[0]).toMatchObject({stableIdentityGroupKey: storedById.get(sameDay)!.stableIdentityGroupKey});
		expect(added[0].stableIdentityKey).not.toBe(storedById.get(sameDay)!.stableIdentityKey);
		expect(await stored()).toEqual(storedBefore);
		expect(await importTables().connections.findOneByOrFail({id: account.connectionId})).toEqual(connectionBefore);
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toEqual(accountBefore);
		expect(await storedBalances()).toEqual(balancesBefore);
		expect(await fileConnection(ownerId)).toBeNull();
		const refusedBalance = await setBalance(agent, account.connectionId, account.id, '1.00').expect(409);
		expect(refusedBalance.body).toMatchObject({code: 'balance_from_bank'});
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toEqual(accountBefore);

		const again = await importFile(agent, statement);
		expect(again.body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 6,
			rowsMatchedByReference: 3,
			rowsMatchedByBalance: 1,
			rowsMatchedByDate: 2,
			rowsDoubtful: 3,
		});

		const candidate = (id: string) => {
			const row = storedById.get(id)!;
			return {
				id,
				transactionDate: row.transactionDate,
				bookingDate: row.bookingDate,
				valueDate: row.valueDate,
				amount: row.amount,
				currency: 'EUR',
				displayDescription: row.displayDescription,
				counterpartyName: null,
			};
		};
		const listedRows = (await doubtfulRowsOf(agent, imported.body.id)).sort(byReference);
		expect(listedRows).toEqual([
			{
				id: expect.any(String),
				bankAccountId: account.id,
				importedTransactionId: null,
				row: expect.objectContaining({
					amount: '-11.00',
					bookingDate: '2026-03-10',
					bankReference: 'FILE-REF-6',
				}),
				candidates: doubtfulCandidates.slice(0, 2).map(candidate),
			},
			{
				id: expect.any(String),
				bankAccountId: account.id,
				importedTransactionId: null,
				row: expect.objectContaining({
					amount: '-13.00',
					bookingDate: '2026-03-10',
					bankReference: 'FILE-REF-7',
				}),
				candidates: doubtfulCandidates.slice(2).map(candidate),
			},
			{
				id: expect.any(String),
				bankAccountId: account.id,
				importedTransactionId: null,
				row: expect.objectContaining({
					amount: '-17.00',
					bookingDate: '2026-03-10',
					bankReference: 'FILE-REF-8',
				}),
				candidates: [candidate(otherReference)],
			},
		]);
		const [asNew, asDuplicate, asNewDespiteNearby] = listedRows;
		const resolve = (rowId: string, body: object) => resolveRow(agent, imported.body.id, rowId, body);

		const notACandidate = await resolve(asDuplicate.id, {
			decision: 'duplicate',
			transactionId: doubtfulCandidates[0],
		}).expect(400);
		expect(notACandidate.body).toEqual({
			statusCode: 400,
			code: 'not_a_candidate',
			message: BANK_IMPORT_REQUEST_ERROR_MESSAGES.not_a_candidate,
		});
		const afterNew = await resolve(asNew.id, {decision: 'new'}).expect(200);
		expect(afterNew.body).toMatchObject({rowsAdded: 3, rowsAlreadyPresent: 4, rowsDoubtful: 2});
		const [addedAsNew] = await importTables().transactions.findBy({
			importId: imported.body.id,
			entryReference: 'FILE-REF-6',
		});
		const againListed = await doubtfulRowsOf(agent, again.body.id);
		const againAsNew = againListed.find(({row}) => row.bankReference === 'FILE-REF-6')!;
		expect(againAsNew.candidates.map(({id}) => id)).toEqual([...doubtfulCandidates.slice(0, 2), addedAsNew.id]);
		expect(
			againListed
				.filter(({row}) => row.bankReference !== 'FILE-REF-6')
				.map(({candidates}) => candidates.length)
				.sort(),
		).toEqual([1, 2]);
		const rowsBeforeAnswer = await importTables().transactions.countBy({bankAccountId: account.id});
		const againAnswered = await resolveRow(agent, again.body.id, againAsNew.id, {
			decision: 'duplicate',
			transactionId: addedAsNew.id,
		}).expect(200);
		expect(againAnswered.body).toMatchObject({rowsAdded: 0, rowsAlreadyPresent: 7, rowsDoubtful: 2});
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(rowsBeforeAnswer);
		await removeImport(agent, again.body.id);
		expect(await importTables().doubtfulRows.countBy({importId: again.body.id, resolution: IsNull()})).toBe(0);
		const afterDuplicate = await resolve(asDuplicate.id, {
			decision: 'duplicate',
			transactionId: doubtfulCandidates[3],
		}).expect(200);
		expect(afterDuplicate.body).toMatchObject({rowsAdded: 3, rowsAlreadyPresent: 5, rowsDoubtful: 1});
		await setSyncCoverage(account.id, '2026-03-01', '2026-03-31');
		const afterNewDespiteNearby = await resolve(asNewDespiteNearby.id, {decision: 'new'}).expect(200);
		await setSyncCoverage(account.id, accountBefore.syncCoveredFrom, accountBefore.syncCoveredThrough);
		expect(afterNewDespiteNearby.body).toMatchObject({rowsAdded: 4, rowsAlreadyPresent: 5, rowsDoubtful: 0});
		expect((await resolve(asNew.id, {decision: 'new'}).expect(409)).body).toEqual({
			statusCode: 409,
			code: 'row_answered',
			message: BANK_IMPORT_REQUEST_ERROR_MESSAGES.row_answered,
		});
		await agent.get(`/bank-imports/${imported.body.id}/doubtful-rows`).expect(200, []);
		const addedBy = (reference: string) =>
			importTables().transactions.findOneByOrFail({importId: imported.body.id, entryReference: reference});
		const shown = (transaction: BankTransaction) => ({
			id: transaction.id,
			transactionDate: transaction.transactionDate,
			bookingDate: transaction.bookingDate,
			valueDate: transaction.valueDate,
			amount: transaction.amount,
			currency: transaction.currency,
			displayDescription: transaction.displayDescription,
			counterpartyName: transaction.counterpartyName,
		});
		const decided = (await agent.get(`/bank-imports/${imported.body.id}/decided-rows`).expect(200))
			.body as BankImportDecidedRow[];
		expect(decided.sort(byReference)).toEqual([
			{
				id: asNew.id,
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-11.00', bankReference: 'FILE-REF-6'}),
				decision: 'new',
				transaction: shown(await addedBy('FILE-REF-6')),
			},
			{
				id: asDuplicate.id,
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-13.00', bankReference: 'FILE-REF-7'}),
				decision: 'duplicate',
				transaction: candidate(doubtfulCandidates[3]),
			},
			{
				id: asNewDespiteNearby.id,
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-17.00', bankReference: 'FILE-REF-8'}),
				decision: 'new',
				transaction: shown(await addedBy('FILE-REF-8')),
			},
		] satisfies BankImportDecidedRow[]);
		expect(
			(await importTables().transactions.find({where: {importId: imported.body.id}}))
				.map(({entryReference}) => entryReference)
				.sort(),
		).toEqual(['FILE-REF-3B', 'FILE-REF-5', 'FILE-REF-6', 'FILE-REF-8']);
		expect(await stored()).toEqual(storedBefore);

		await removeImport(agent, imported.body.id);

		expect(
			await importTables().transactions.find({where: {bankAccountId: account.id}, order: {id: 'ASC'}}),
		).toEqual(storedBefore);
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toEqual(accountBefore);
	});

	const entry = (amount: string, bookingDate: string, reference: string): CamtEntry => ({
		amount,
		bookingDate,
		reference,
		info: `Example Shop ${reference}`,
	});

	const byReference = (left: {row: {bankReference: string | null}}, right: {row: {bankReference: string | null}}) =>
		(left.row.bankReference ?? '').localeCompare(right.row.bankReference ?? '');

	const APRIL = Array.from({length: 21}, (_, day) => ({
		amount: `-${101 + day}.00`,
		bookingDate: `2026-04-${String(day + 1).padStart(2, '0')}`,
	}));
	const COFFEE = {amount: '-2.50', bookingDate: '2026-04-27'};
	const syncedThroughApril = (account: TestBankAccountInput = {}): TestBankAccountInput => ({
		iban: EXAMPLE_IBAN,
		...account,
		transactions: [
			...(account.transactions ?? []),
			...APRIL.map((row, day) => ({...row, entryReference: `SYNC-${day}`})),
			{...COFFEE, entryReference: 'SYNC-C1'},
			{...COFFEE, entryReference: 'SYNC-C2'},
		],
	});

	async function importEarlierRow(agent: TestAgent) {
		const earlier = await importFile(
			agent,
			Buffer.from(camt053([{entries: [entry('99.00', '2026-04-09', 'FILE-OLD')]}])),
		);
		return importTables().transactions.findOneByOrFail({importId: earlier.body.id});
	}

	const aprilStatement = (reference: (day: number) => string, statementAccount: {otherId?: string} = {}) =>
		Buffer.from(
			camt053([
				{
					...statementAccount,
					entries: [
						...APRIL.map(({amount, bookingDate}, day) =>
							entry(amount.slice(1), bookingDate, reference(day)),
						),
						entry('2.50', COFFEE.bookingDate, 'FILE-C1'),
						entry('2.50', COFFEE.bookingDate, 'FILE-C2'),
						entry('55.00', '2026-04-15', 'FILE-NEW'),
						entry('99.00', '2026-04-10', 'FILE-NEXT'),
					],
				},
			]),
		);

	it('matches rows by date when their references are a bank transaction code or none at all', async () => {
		const {agent} = await createOwner();
		await addBankAccount(agent, {
			iban: EXAMPLE_IBAN,
			transactions: [
				{amount: '-20.00', bookingDate: '2026-03-11', entryReference: 'BANK-REF-1'},
				{amount: '-7.00', bookingDate: '2026-03-13'},
				{amount: '-17.00', bookingDate: '2026-03-12', entryReference: 'BANK-REF-8'},
				{amount: '-1200.00', bookingDate: '2026-03-26', entryReference: '6091 BGINB'},
			],
		});
		const untrusted = await importFiles(agent, [NONREF_CAMT, TYPE_CODE_MT940]).expect(201);
		expect(untrusted.body).toMatchObject({
			rowsAdded: 1,
			rowsAlreadyPresent: 3,
			rowsMatchedByReference: 0,
			rowsMatchedByDate: 3,
			rowsDoubtful: 0,
		} satisfies Partial<BankImportSummary>);
		expect(
			(await importTables().transactions.find({where: {importId: untrusted.body.id}})).map(
				({bookingDate, amount}) => [bookingDate, amount],
			),
		).toEqual([['2026-04-27', '-1200.00000000']]);
	});

	async function heldReferences(agent: TestAgent, importId: string) {
		return (await doubtfulRowsOf(agent, importId))
			.map(({row, candidates}) => [row.bankReference, candidates.map(({id}) => id).sort()])
			.sort();
	}

	it("matches a statement whose references are not the bank's by date, unless one reference or the account named only by the request makes that unsafe", async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(agent, syncedThroughApril());
		const storedRows = () =>
			importTables().transactions.find({
				where: {bankAccountId: account.id, importId: IsNull()},
				order: {id: 'ASC'},
			});
		const storedBefore = await storedRows();
		const earlierRow = await importEarlierRow(agent);

		const sharingOne = await importFiles(agent, [
			aprilStatement((day) => (day === 0 ? 'SYNC-0' : `FILE-${day}`)),
		]).expect(201);
		expect(sharingOne.body).toMatchObject({
			rowsAdded: 1,
			rowsMatchedByReference: 1,
			rowsMatchedByDate: 0,
			rowsDoubtful: 23,
		} satisfies Partial<BankImportSummary>);
		await removeImport(agent, sharingOne.body.id);

		const unrelated = await importFiles(agent, [aprilStatement((day) => `FILE-${day}`)]).expect(201);

		const fallback = {
			rowsAdded: 1,
			rowsAlreadyPresent: 23,
			rowsMatchedByReference: 0,
			rowsMatchedByDate: 23,
			rowsDoubtful: 1,
		} satisfies Partial<BankImportSummary>;
		expect(unrelated.body).toMatchObject(fallback);
		expect(await heldReferences(agent, unrelated.body.id)).toEqual([['FILE-NEXT', [earlierRow.id]]]);
		expect(
			(await importTables().transactions.find({where: {importId: unrelated.body.id}})).map(
				({entryReference}) => entryReference,
			),
		).toEqual(['FILE-NEW']);
		expect(await storedRows()).toEqual(storedBefore);
		await removeImport(agent, unrelated.body.id);

		const named = await importFiles(agent, [aprilStatement((day) => `FILE-${day}`)])
			.field('bankAccountId', account.id)
			.expect(201);
		expect(named.body).toMatchObject(fallback);
		await removeImport(agent, named.body.id);

		const chosen = await importFiles(agent, [
			aprilStatement((day) => `FILE-${day}`, {otherId: 'EXAMPLE-ACCOUNT-7'}),
		])
			.field('bankAccountId', account.id)
			.expect(201);
		expect(chosen.body).toMatchObject(fallback);
		expect(await heldReferences(agent, chosen.body.id)).toEqual([['FILE-NEXT', [earlierRow.id]]]);
		await removeImport(agent, chosen.body.id);

		const fewProbed = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						otherId: 'EXAMPLE-ACCOUNT-7',
						entries: APRIL.slice(0, 19).map(({amount, bookingDate}, day) =>
							entry(amount.slice(1), bookingDate, `FILE-${day}`),
						),
					},
				]),
			),
		])
			.field('bankAccountId', account.id)
			.expect(201);
		expect(fewProbed.body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 0,
			rowsDoubtful: 19,
		} satisfies Partial<BankImportSummary>);
		await removeImport(agent, fewProbed.body.id);

		await setProviderFields(account.id, {iban: null, identificationHash: EXAMPLE_IBAN_HASH});
		const byHash = await importFiles(agent, [aprilStatement((day) => `FILE-${day}`)])
			.field('bankAccountId', account.id)
			.expect(201);
		expect(byHash.body).toMatchObject(fallback);
		await removeImport(agent, byHash.body.id);
	});

	const UNKNOWN_ROW_ID = '00000000-0000-4000-8000-000000000001';

	it.each([
		{problem: 'names no transaction', answer: {decision: 'duplicate'}, field: 'transactionId'},
		{problem: 'is neither a duplicate nor new', answer: {decision: 'later'}, field: 'decision'},
	])('refuses an answer about a doubtful row that $problem', async ({answer, field}) => {
		const {agent} = await createOwner();
		const imported = await importFiles(agent, [aprilStatement((day) => `FILE-${day}`)]).expect(201);

		expectInvalidField(await resolveRow(agent, imported.body.id, UNKNOWN_ROW_ID, answer).expect(400), field);
	});

	it.each([
		{problem: 'names no row', rowIds: [], field: 'rowIds'},
		{problem: 'names a row by anything but its id', rowIds: ['not-a-uuid'], field: 'rowIds.0'},
	])('refuses a request to add rows the bank never sent that $problem', async ({rowIds, field}) => {
		const {agent} = await createOwner();
		const imported = await importFiles(agent, [aprilStatement((day) => `FILE-${day}`)]).expect(201);

		expectInvalidField(await addNeverSentRows(agent, imported.body.id, rowIds).expect(400), field);
	});

	it('sets aside rows the bank never sent on days its sync is final for, and adds those the owner chooses in the reporting currency an ongoing change commits', async () => {
		const {id: ownerId, agent} = await createOwner();
		const dataSource = getApp().get(DataSource);
		const account = await addBankAccount(agent, syncedThroughApril());
		await importEarlierRow(agent);
		await setSyncCoverage(account.id, '2026-03-20', '2026-05-31');
		const final = await importFiles(agent, [aprilStatement((day) => `FILE-${day}`)]).expect(201);
		expect(final.body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 23,
			rowsMatchedByDate: 23,
			rowsDoubtful: 0,
			rowsNotInBank: 2,
		} satisfies Partial<BankImportSummary>);
		expect(await importTables().transactions.countBy({importId: final.body.id})).toBe(0);
		await agent.get(`/bank-imports/${final.body.id}/doubtful-rows`).expect(200, []);
		const neverSent = await neverSentRowsOf(agent, final.body.id);
		expect(neverSent).toEqual([
			{
				id: expect.any(String),
				kind: 'not_in_bank',
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-99.00', bookingDate: '2026-04-10', bankReference: 'FILE-NEXT'}),
			},
			{
				id: expect.any(String),
				kind: 'not_in_bank',
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-55.00', bookingDate: '2026-04-15', bankReference: 'FILE-NEW'}),
			},
		]);
		const [notSentNext, notSentNew] = neverSent;
		await resolveRow(agent, final.body.id, notSentNew.id, {decision: 'new'}).expect(
			404,
			refusal(404, 'row_not_found'),
		);
		const addedOne = await addNeverSentRows(agent, final.body.id, [notSentNext.id]).expect(200);
		expect(addedOne.body).toMatchObject({rowsAdded: 1, rowsAlreadyPresent: 23, rowsDoubtful: 0, rowsNotInBank: 1});
		const addedNext = await importTables().transactions.findOneByOrFail({
			importId: final.body.id,
			entryReference: 'FILE-NEXT',
		});
		expect(await importTables().doubtfulRows.findOneByOrFail({id: notSentNext.id})).toMatchObject({
			resolution: 'new',
			resolvedTransactionId: addedNext.id,
		});
		expect(await importTables().doubtfulRows.findOneByOrFail({id: notSentNew.id})).toMatchObject({
			resolution: null,
			resolvedTransactionId: null,
		});
		expect(
			(await addNeverSentRows(agent, final.body.id, [notSentNew.id, notSentNext.id]).expect(409)).body,
		).toEqual({
			statusCode: 409,
			code: 'row_added',
			message: BANK_IMPORT_REQUEST_ERROR_MESSAGES.row_added,
		});
		let commitChange!: () => void;
		const changeHolds = new Promise<void>((resolve) => (commitChange = resolve));
		let changeStarted!: () => void;
		const changeLocked = new Promise<void>((resolve) => (changeStarted = resolve));
		const change = dataSource.transaction(async (manager) => {
			await lockReportingCurrencyForChange(manager, ownerId);
			await manager
				.getRepository(Account)
				.update({id: ownerId}, {baseCurrency: 'GBP', baseCurrencyState: 'CONFIRMED'});
			changeStarted();
			await changeHolds;
		});
		await changeLocked;
		const addingNew = addNeverSentRows(agent, final.body.id, [notSentNew.id]).then((reply) => reply);
		try {
			await waitForLocks(dataSource, 1);
		} finally {
			commitChange();
		}
		const [, addedNew] = await Promise.all([change, addingNew]);
		expect(addedNew.status).toBe(200);
		expect(addedNew.body).toMatchObject({rowsAdded: 2, rowsNotInBank: 0});
		expect(
			await importTables().transactions.findOneByOrFail({importId: final.body.id, entryReference: 'FILE-NEW'}),
		).toMatchObject({amountInBaseCurrency: null, baseAmountMethod: null});
		await agent.get(`/bank-imports/${final.body.id}/never-sent-rows`).expect(200, []);
		expect(
			(await importTables().transactions.find({where: {importId: final.body.id}}))
				.map(({entryReference}) => entryReference)
				.sort(),
		).toEqual(['FILE-NEW', 'FILE-NEXT']);
		await removeImport(agent, final.body.id);
		expect(await importTables().transactions.countBy({importId: final.body.id})).toBe(0);
	});

	it('adds rows from the day of a pending bank row on, even on days the sync covered', async () => {
		const {agent} = await createOwner();
		await addBankAccount(
			agent,
			syncedThroughApril({
				syncCoveredFrom: '2026-03-20',
				syncCoveredThrough: '2026-05-31',
				transactions: [{amount: '-3.00', bookingDate: '2026-04-12', pending: true}],
			}),
		);

		const pending = await importFiles(agent, [aprilStatement((day) => `FILE-${day}`)]).expect(201);
		expect(pending.body).toMatchObject({
			rowsAdded: 1,
			rowsAlreadyPresent: 23,
			rowsDoubtful: 0,
			rowsNotInBank: 1,
		} satisfies Partial<BankImportSummary>);
		expect(
			(await importTables().transactions.find({where: {importId: pending.body.id}})).map(
				({entryReference}) => entryReference,
			),
		).toEqual(['FILE-NEW']);
		await removeImport(agent, pending.body.id);
		expect(await importTables().doubtfulRows.countBy({importId: pending.body.id})).toBe(0);
	});

	it('adds a row the bank never sent to the balance of an account kept from its removed bank', async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(
			agent,
			syncedThroughApril({
				syncCoveredFrom: '2026-03-01',
				syncCoveredThrough: '2026-05-31',
				transactions: [
					{
						amount: '-30.00',
						bookingDate: '2026-03-12',
						balanceAfterAmount: '470.00',
						balanceAfterCurrency: 'EUR',
					},
				],
			}),
		);
		const withBalance = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						opening: '1000.00',
						openingDate: '2026-04-15',
						closing: '945.00',
						closingDate: '2026-04-15',
						entries: [entry('55.00', '2026-04-15', 'FILE-NEW')],
					},
				]),
			),
		]).expect(201);
		expect(withBalance.body).toMatchObject({rowsAdded: 0, rowsNotInBank: 1});

		await agent.delete(`/bank-connections/${account.connectionId}`).send({keepAccounts: true}).expect(204);

		expect(await balanceFields(account.id)).toMatchObject({currentBalanceAmount: '-1866.00000000'});
		const [neverSent] = await neverSentRowsOf(agent, withBalance.body.id);
		await addNeverSentRows(agent, withBalance.body.id, [neverSent.id]).expect(200);
		expect(await balanceFields(account.id)).toMatchObject({currentBalanceAmount: '229.00000000'});
	});

	it('lists each import with the open rows it holds, fewer once the owner answers or adds one', async () => {
		const {agent} = await createOwner();
		await addBankAccount(agent, {
			iban: EXAMPLE_IBAN,
			syncCoveredFrom: '2026-03-24',
			syncCoveredThrough: '2026-05-08',
			transactions: [
				{amount: '-11.00', bookingDate: '2026-03-01'},
				{amount: '-11.00', bookingDate: '2026-03-03'},
			],
		});
		const importEntries = async (entries: CamtEntry[]) =>
			(await importFile(agent, Buffer.from(camt053([{entries}])))).body as BankImportSummary;
		const settled = await importEntries([entry('5.00', '2026-02-01', 'R-1')]);
		const mixed = await importEntries([
			entry('11.00', '2026-03-02', 'R-2'),
			entry('12.00', '2026-04-15', 'R-3'),
			entry('13.00', '2026-04-16', 'R-4'),
		]);
		const doubtful = await importEntries([
			entry('11.00', '2026-03-02', 'R-5'),
			entry('11.00', '2026-03-02', 'R-6'),
		]);
		const listedImports = async () =>
			((await agent.get('/bank-imports').expect(200)).body as BankImportList).imports;

		expect(settled).toMatchObject({rowsAdded: 1, rowsDoubtful: 0, rowsNotInBank: 0, rowsRemovedBySync: 0});
		expect(mixed).toMatchObject({rowsAdded: 0, rowsDoubtful: 1, rowsNotInBank: 2, rowsRemovedBySync: 0});
		expect(doubtful).toMatchObject({rowsAdded: 0, rowsDoubtful: 2, rowsNotInBank: 0, rowsRemovedBySync: 0});
		expect(await listedImports()).toEqual([doubtful, mixed, settled]);

		const [question] = await doubtfulRowsOf(agent, mixed.id);
		const answered = (await resolveRow(agent, mixed.id, question.id, {decision: 'new'}).expect(200))
			.body as BankImportSummary;
		expect(answered).toMatchObject({rowsAdded: 1, rowsDoubtful: 0, rowsNotInBank: 2});
		const [neverSent] = await neverSentRowsOf(agent, mixed.id);
		const added = (await addNeverSentRows(agent, mixed.id, [neverSent.id]).expect(200)).body as BankImportSummary;
		expect(added).toMatchObject({rowsAdded: 2, rowsDoubtful: 0, rowsNotInBank: 1});
		expect(await listedImports()).toEqual([doubtful, added, settled]);
	});

	it('keeps doubtful and never-sent rows and their decisions to the owner', async () => {
		const {agent} = await createOwner();
		const other = await createOwner();
		await addBankAccount(agent, {
			iban: EXAMPLE_IBAN,
			syncCoveredFrom: '2026-03-24',
			syncCoveredThrough: '2026-05-08',
			transactions: [
				{amount: '-11.00', bookingDate: '2026-03-01'},
				{amount: '-11.00', bookingDate: '2026-03-03'},
			],
		});
		const imported = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							{amount: '11.00', bookingDate: '2026-03-02', reference: 'R-1'},
							{amount: '12.00', bookingDate: '2026-04-15', reference: 'R-2'},
						],
					},
				]),
			),
		]).expect(201);
		expect(imported.body).toMatchObject({rowsAdded: 0, rowsDoubtful: 1, rowsNotInBank: 1});
		const [neverSent] = (await agent.get(`/bank-imports/${imported.body.id}/never-sent-rows`).expect(200))
			.body as BankImportNeverSentRow[];
		await other.agent
			.get(`/bank-imports/${imported.body.id}/never-sent-rows`)
			.expect(404, refusal(404, 'import_not_found'));
		await addNeverSentRows(other.agent, imported.body.id, [neverSent.id]).expect(404);
		await agent
			.post(`/bank-imports/${imported.body.id}/never-sent-rows/add`)
			.set('Origin', 'https://other.example.test')
			.send({rowIds: [neverSent.id]})
			.expect(403);
		expect(await importTables().doubtfulRows.findOneByOrFail({id: neverSent.id})).toMatchObject({resolution: null});
		const [row] = (await agent.get(`/bank-imports/${imported.body.id}/doubtful-rows`).expect(200)).body as Array<{
			id: string;
		}>;

		await other.agent
			.get(`/bank-imports/${imported.body.id}/doubtful-rows`)
			.expect(404, refusal(404, 'import_not_found'));
		await other.agent.get(`/bank-imports/${imported.body.id}/decided-rows`).expect(404);
		await resolveRow(other.agent, imported.body.id, row.id, {decision: 'new'}).expect(404);
		await agent
			.post(`/bank-imports/${imported.body.id}/doubtful-rows/${row.id}/resolve`)
			.set('Origin', 'https://other.example.test')
			.send({decision: 'new'})
			.expect(403);

		expect(await importTables().doubtfulRows.findOneByOrFail({id: row.id})).toMatchObject({resolution: null});
	});

	it('keeps an imported-files account while another import holds an open doubtful row for it', async () => {
		const {agent} = await createOwner();
		const first = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							{amount: '11.00', bookingDate: '2026-03-01', reference: 'R-1'},
							{amount: '11.00', bookingDate: '2026-03-03', reference: 'R-2'},
						],
					},
				]),
			),
		]).expect(201);
		const second = await importFiles(agent, [
			Buffer.from(camt053([{entries: [{amount: '11.00', bookingDate: '2026-03-02', reference: 'R-3'}]}])),
		]).expect(201);
		expect(second.body).toMatchObject({rowsAdded: 0, rowsDoubtful: 1});

		await removeImport(agent, first.body.id);

		const [row] = (await agent.get(`/bank-imports/${second.body.id}/doubtful-rows`).expect(200)).body as Array<{
			id: string;
			candidates: unknown[];
		}>;
		expect(row.candidates).toEqual([]);
		const resolved = await resolveRow(agent, second.body.id, row.id, {decision: 'new'}).expect(200);
		expect(resolved.body).toMatchObject({rowsAdded: 1, rowsDoubtful: 0});
		expect(await importTables().transactions.countBy({importId: second.body.id})).toBe(1);
	});
});
