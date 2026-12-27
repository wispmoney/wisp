import type {BankImportList, BankImportSummary, BankTransactionsResponse} from '@wisp/contracts';
import {createHash, randomUUID} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';
import {DataSource, EntitySubscriberInterface} from 'typeorm';

import {BankAccount} from '@modules/banking/bank-account.entity';

import {PASSWORD_PROTECTED_XLS} from '../../fixtures/old-excel.fixture';
import {
	EXAMPLE_IBAN,
	OTHER_EXAMPLE_IBAN,
	camt053,
	createZip,
	exampleNlIban,
} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {
	accountReply,
	addBankAccount,
	balanceFields,
	fileConnection,
	importTables,
	listedValues,
	missesOf,
	ownerRows,
	removeImport,
	rowContent,
} from '../../utils/bank-import-data';
import {
	ARCHIVE,
	ARCHIVE_ROWS,
	BANK_CODE_OTHER_ROWS_OFX,
	ING_CSV,
	OTHER_STATEMENT,
	STATEMENT_FILES,
	debit,
	exampleStatement,
	localAccountStatement,
	revolutStatement,
} from '../../utils/bank-import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {LIST, TOTALS} from '../../utils/report-utils';

enableFileImportE2e();

type Mt940Row = readonly [bookingDate: string, amount: string];
// MT940: lists rows oldest first, and their balances too.
const OLDEST_FIRST_ROWS: readonly Mt940Row[] = [
	['2026-03-02', '-10.00'],
	['2026-03-02', '-20.00'],
	['2026-03-02', '30.00'],
	['2026-03-04', '-40.00'],
	['2026-03-04', '-50.00'],
];

function mt940OfArchiveAccount(statements: ReadonlyArray<readonly Mt940Row[]>): Buffer {
	let cents = 100_000;
	const money = (value: number) =>
		`${Math.abs(value / 100)
			.toFixed(2)
			.replace('.', ',')}`;
	const lines = statements.flatMap((rows, index) => {
		const opening = cents;
		const entries = rows.flatMap(([day, amount], row) => {
			const value = Math.round(Number(amount) * 100);
			cents += value;
			const date = day.slice(2).replaceAll('-', '');
			return [
				`:61:${date}${date.slice(2)}${value < 0 ? 'D' : 'C'}${money(value)}NTRFNONREF`,
				`:86:Example row ${row + 1}`,
			];
		});
		const last = rows.at(-1)![0].slice(2).replaceAll('-', '');
		const first = rows[0][0].slice(2).replaceAll('-', '');
		return [
			`:20:EXAMPLE-${index + 1}`,
			`:25:${EXAMPLE_IBAN}`,
			`:28C:${index + 1}/1`,
			`:60F:C${first}EUR${money(opening)}`,
			...entries,
			`:62F:C${last}EUR${money(cents)}`,
			'-',
		];
	});
	return Buffer.from([...lines, ''].join('\r\n'));
}

describe('Bank imports', () => {
	jest.setTimeout(60_000);

	async function countAccountReads<T>(work: () => Promise<T>): Promise<{reply: T; reads: number}> {
		let reads = 0;
		const {subscribers} = getApp().get(DataSource);
		const subscriber: EntitySubscriberInterface<BankAccount> = {
			listenTo: () => BankAccount,
			afterLoad: () => {
				reads += 1;
			},
		};
		subscribers.push(subscriber);
		try {
			return {reply: await work(), reads};
		} finally {
			subscribers.splice(subscribers.indexOf(subscriber), 1);
		}
	}

	it('imports a statement archive into a new account, leaves its payments uncategorized with AI categorization off, adds nothing on a second drop and reads the unzipped files the same way', async () => {
		const {id: ownerId, agent} = await createOwner();

		const first = await importFile(agent, ARCHIVE);

		const connection = await fileConnection(ownerId);
		expect(connection).toMatchObject({
			provider: 'file',
			aspspName: 'Imported files',
			aspspCountry: 'ZZ',
			status: 'AUTHORIZED',
			syncStatus: 'IDLE',
			nextSyncAt: null,
			consentValidUntil: null,
			providerSessionId: null,
		});
		const [account] = await importTables().bankAccounts.find({where: {bankConnection: {id: connection!.id}}});
		expect(account).toMatchObject({
			iban: EXAMPLE_IBAN,
			providerAccountId: `file:${EXAMPLE_IBAN}:EUR`,
			identificationHash: `file:${createHash('sha256').update(`${EXAMPLE_IBAN}:EUR`).digest('hex')}`,
			name: 'NL91 ABNA 0417 1643 00',
			currency: 'EUR',
			isActive: true,
			currentBalanceAmount: '2570.56000000',
		});
		expect(first.body).toEqual({
			id: expect.any(String),
			bankId: null,
			format: 'camt053',
			layout: null,
			filesCount: 1,
			rowsParsed: 7,
			rowsAdded: 7,
			rowsAlreadyPresent: 0,
			rowsMatchedByReference: 0,
			rowsMatchedByBalance: 0,
			rowsMatchedByDate: 0,
			rowsDoubtful: 0,
			rowsNotInBank: 0,
			rowsRemovedBySync: 0,
			dateFrom: '2026-03-02',
			dateTo: '2026-03-04',
			accounts: [
				{
					id: account.id,
					name: 'NL91 ABNA 0417 1643 00',
					currency: 'EUR',
					created: true,
					removedWithImport: true,
				},
			],
			accountsWithoutBalance: [],
			statementGaps: [],
			createdAt: expect.any(String),
		} satisfies BankImportSummary);

		const rows = await ownerRows(ownerId);
		expect(
			rows.map(({bookingDate, valueDate, amount, entryReference, balanceAfterAmount}) => ({
				bookingDate,
				valueDate,
				amount,
				entryReference,
				balanceAfterAmount,
			})),
		).toEqual(ARCHIVE_ROWS);
		expect(rows.every((row) => row.importId === first.body.id && row.bankAccountId === account.id)).toBe(true);
		const newestFirst = ARCHIVE_ROWS.map(({entryReference}) => entryReference).reverse();
		expect(await listedValues(agent, 'entryReference')).toEqual(newestFirst);
		expect(rows[2]).toMatchObject({
			creditDebitIndicator: 'CRDT',
			transactionStatus: 'BOOK',
			counterpartyName: 'Werkgever Example NV',
			counterpartyIban: 'NL39RABO0300065264',
			remittanceInformation: 'Salaris februari & bonus',
			referenceNumber: 'SAL-2026-02',
			balanceAfterCurrency: 'EUR',
			bankTransactionCode: 'RCDT',
			bankTransactionSubCode: 'ESCT',
			amountInBaseCurrency: '2500.00',
			baseAmountMethod: 'SAME',
		});
		expect(rows[0]).toMatchObject({
			creditDebitIndicator: 'DBIT',
			counterpartyName: null,
			description: expect.stringContaining('Bakkerij Voorbeeld'),
		});
		const {body: reviewCounts} = await agent.get('/bank-transactions/review-counts').expect(200);
		expect(reviewCounts).toMatchObject({categorizing: 0, uncategorized: 7});

		const again = await importFile(agent, ARCHIVE);
		expect(again.body).toMatchObject({
			rowsParsed: 7,
			rowsAdded: 0,
			rowsAlreadyPresent: 7,
			rowsMatchedByReference: 7,
			accounts: [{id: account.id, created: false}],
		});
		expect(await ownerRows(ownerId)).toHaveLength(7);

		await removeImport(agent, first.body.id);
		expect(await ownerRows(ownerId)).toEqual([]);
		expect(await importTables().bankAccounts.countBy({bankConnection: {id: connection!.id}})).toBe(0);

		const unzipped = await importFiles(agent, STATEMENT_FILES).expect(201);
		expect(unzipped.body).toMatchObject({filesCount: 3, rowsParsed: 7, rowsAdded: 7, rowsAlreadyPresent: 0});
		expect((await ownerRows(ownerId)).map(rowContent)).toEqual(rows.map(rowContent));
		expect(await listedValues(agent, 'entryReference')).toEqual(newestFirst);

		const history = await agent.get('/bank-imports').expect(200);
		expect((history.body as BankImportList).imports.map(({id}) => id)).toEqual([unzipped.body.id, again.body.id]);

		await removeImport(agent, unzipped.body.id);
		const newestFirstAmounts = OLDEST_FIRST_ROWS.map(([, amount]) => `${amount}000000`).reverse();
		for (const statements of [[OLDEST_FIRST_ROWS], [OLDEST_FIRST_ROWS.slice(0, 3), OLDEST_FIRST_ROWS.slice(3)]]) {
			const oldestFirst = await importFiles(agent, [mt940OfArchiveAccount(statements)]).expect(201);
			expect(oldestFirst.body).toMatchObject({format: 'mt940', rowsAdded: OLDEST_FIRST_ROWS.length});
			expect(await listedValues(agent, 'amount')).toEqual(newestFirstAmounts);
			await removeImport(agent, oldestFirst.body.id);
		}
	});

	it('says which accounts removing an import leaves empty and lists its rows, then removes exactly those rows and accounts, keeping the rows of another and every other account', async () => {
		const {id: ownerId, agent} = await createOwner();
		const emptyAccount = await addBankAccount(agent, {name: 'Example savings', balance: '120.00'});
		await agent.delete(`/bank-connections/${emptyAccount.connectionId}`).send({keepAccounts: true}).expect(204);
		const emptyAccountReply = await accountReply(agent, emptyAccount.id);
		expect(emptyAccountReply).toMatchObject({name: 'Example savings', currentBalanceAmount: '120.00000000'});
		const archive = await importFile(agent, ARCHIVE);
		const extraEntry = Buffer.from(
			camt053([
				{
					sequence: '64',
					entries: [
						{
							amount: '3.00',
							reference: '6064000000000001',
							bookingDate: '2026-03-05',
							info: 'Example Shop',
						},
					],
				},
			]),
		);

		const overlapping = await importFiles(agent, [STATEMENT_FILES[2], extraEntry, OTHER_STATEMENT]).expect(201);
		expect(overlapping.body).toMatchObject({rowsParsed: 7, rowsAdded: 3, rowsAlreadyPresent: 4});
		const touched = overlapping.body.accounts as BankImportSummary['accounts'];
		const archiveAccount = touched.find(({created}) => !created)!;
		const otherAccount = touched.find(({created}) => created)!;
		expect(archiveAccount.id).toBe(archive.body.accounts[0].id);
		const listedImports = ((await agent.get('/bank-imports').expect(200)).body as BankImportList).imports;
		expect(listedImports.find(({id}) => id === overlapping.body.id)!.accounts).toEqual(
			expect.arrayContaining([
				expect.objectContaining({id: archiveAccount.id, removedWithImport: false}),
				expect.objectContaining({id: otherAccount.id, name: otherAccount.name, removedWithImport: true}),
			]),
		);
		expect(listedImports.find(({id}) => id === archive.body.id)!.accounts).toEqual([
			expect.objectContaining({id: archiveAccount.id, removedWithImport: false}),
		]);

		const ownRows = {filter: {bankImportId: overlapping.body.id as string}};
		await agent
			.patch(`/bank-connections/${(await fileConnection(ownerId))!.id}/accounts/${otherAccount.id}`)
			.set('Origin', ORIGIN)
			.send({hidden: true})
			.expect(200);
		const stored = await importTables().transactions.find({
			where: {importId: overlapping.body.id},
			order: {date: 'DESC', createdAt: 'DESC', id: 'DESC'},
		});
		const listed = (await agent.get(LIST).query(ownRows).expect(200)).body as BankTransactionsResponse;
		expect(listed.total).toBe(3);
		expect(listed.transactions.map(({id}) => id)).toEqual(stored.map(({id}) => id));
		expect(new Set(listed.transactions.map(({bankAccountId}) => bankAccountId))).toEqual(
			new Set([archiveAccount.id, otherAccount.id]),
		);
		const secondPage = {...ownRows, pagination: {pageIndex: 1, pageSize: 10}};
		expect((await agent.get(LIST).query(secondPage).expect(200)).body).toEqual({transactions: [], total: 3});
		const searched = {filter: {...ownRows.filter, search: 'cafe'}};
		expect((await agent.get(LIST).query(searched).expect(200)).body).toMatchObject({
			total: 1,
			transactions: [{counterpartyName: null, bankAccountId: otherAccount.id}],
		});
		expect((await agent.get(TOTALS).query(ownRows).expect(200)).body).toMatchObject({count: 3});
		const exported = await agent.get(`${LIST}/export`).query(ownRows).expect(200);
		expect(exported.text.trim().split('\r\n')).toHaveLength(1 + 3);

		await removeImport(agent, overlapping.body.id);

		expect((await agent.get(LIST).query(ownRows).expect(200)).body).toEqual({transactions: [], total: 0});
		const rows = await ownerRows(ownerId);
		expect(rows.map(({entryReference}) => entryReference)).toEqual(
			ARCHIVE_ROWS.map(({entryReference}) => entryReference),
		);
		expect(rows.every(({importId}) => importId === archive.body.id)).toBe(true);
		expect(await importTables().bankAccounts.findOneBy({id: otherAccount.id})).toBeNull();
		expect(await importTables().bankAccounts.findOneBy({id: archiveAccount.id})).not.toBeNull();
		expect(await accountReply(agent, emptyAccount.id)).toEqual(emptyAccountReply);
		expect(await importTables().imports.findOneBy({id: overlapping.body.id})).toBeNull();
		const [left] = ((await agent.get('/bank-imports').expect(200)).body as BankImportList).imports;
		expect(left.accounts).toEqual([expect.objectContaining({id: archiveAccount.id, removedWithImport: true})]);

		await agent
			.delete(`/bank-imports/${overlapping.body.id}`)
			.set('Origin', ORIGIN)
			.expect(404, refusal(404, 'import_not_found'));
	});

	it('imports overlapping statements dropped together as one after the other, and names a gap between statements with its amount', async () => {
		const balances = (opening: string, closing: string, openingDate: string, closingDate: string) => ({
			servicerBic: 'EXAMPLEXX',
			opening,
			closing,
			openingDate,
			closingDate,
		});
		const fifthToSixth = exampleStatement(
			[
				{amount: '-10.00', bookingDate: '2026-10-05', reference: 'R1'},
				{amount: '-20.00', bookingDate: '2026-10-06', reference: 'R2'},
			],
			balances('100.00', '70.00', '2026-10-05', '2026-10-06'),
		);
		const sixthToSeventh = exampleStatement(
			[
				{amount: '-20.00', bookingDate: '2026-10-06', reference: 'R2'},
				{amount: '-15.00', bookingDate: '2026-10-07', reference: 'R3'},
			],
			balances('90.00', '55.00', '2026-10-06', '2026-10-07'),
		);
		const oneByOne = await createOwner();
		await importFile(oneByOne.agent, fifthToSixth);
		await importFile(oneByOne.agent, sixthToSeventh);
		const {id: ownerId, agent} = await createOwner();

		const together = await importFiles(agent, [sixthToSeventh, fifthToSixth]).expect(201);

		const accountId = (together.body as BankImportSummary).accounts[0].id;
		expect(together.body).toMatchObject({
			rowsParsed: 4,
			rowsAdded: 3,
			rowsAlreadyPresent: 1,
			rowsMatchedByReference: 1,
			rowsDoubtful: 0,
			statementGaps: [],
		});
		expect((await ownerRows(ownerId)).map(rowContent)).toEqual((await ownerRows(oneByOne.id)).map(rowContent));
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '55.00000000'});

		const ninth = exampleStatement(
			[{amount: '-10.00', bookingDate: '2026-10-09', reference: 'R4'}],
			balances('50.00', '40.00', '2026-10-09', '2026-10-09'),
		);
		const gapped = await importFiles(agent, [sixthToSeventh, ninth]).expect(201);

		const gap = {bankAccountId: accountId, from: '2026-10-07', to: '2026-10-09', amount: '-5.00', currency: 'EUR'};
		expect(gapped.body).toMatchObject({rowsAdded: 1, rowsAlreadyPresent: 2, statementGaps: [gap]});
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '40.00000000'});
		const history = (await agent.get('/bank-imports').expect(200)).body as BankImportList;
		expect(history.imports.map(({statementGaps}) => statementGaps)).toEqual([[gap], []]);

		const intoSynced = async (syncCoveredFrom: string) => {
			const synced = await createOwner();
			const account = await addBankAccount(synced.agent, {
				iban: EXAMPLE_IBAN,
				syncCoveredFrom,
				syncCoveredThrough: '2026-11-10',
			});
			const imported = await importFiles(synced.agent, [sixthToSeventh, ninth]).expect(201);
			expect(imported.body).toMatchObject({accounts: [{id: account.id}], rowsAdded: 3});
			return {accountId: account.id, gaps: (imported.body as BankImportSummary).statementGaps};
		};
		const partly = await intoSynced('2026-10-08');
		expect(partly.gaps).toEqual([{...gap, bankAccountId: partly.accountId, to: '2026-10-07'}]);
		expect((await intoSynced('2026-10-07')).gaps).toEqual([]);
	});

	it('keeps an import to its owner', async () => {
		const {id: ownerId, agent} = await createOwner();
		const other = await createOwner();
		const imported = await importFile(agent, ARCHIVE);

		await other.agent.get('/bank-imports').expect(200, {imports: [], mapper: false});
		await other.agent
			.delete(`/bank-imports/${imported.body.id}`)
			.set('Origin', ORIGIN)
			.expect(404, refusal(404, 'import_not_found'));
		await addBankAccount(other.agent, {transactions: [{amount: '-20.00', bookingDate: '2026-03-05'}]});
		const ownRows = {filter: {bankImportId: imported.body.id as string}};
		expect((await other.agent.get(LIST).query(ownRows).expect(200)).body).toEqual({transactions: [], total: 0});
		expect((await other.agent.get(TOTALS).query(ownRows).expect(200)).body).toMatchObject({count: 0});
		expect((await agent.get(LIST).query(ownRows).expect(200)).body).toMatchObject({total: 7});

		expect(await ownerRows(ownerId)).toHaveLength(7);
		expect(await fileConnection(other.id)).toBeNull();
	});

	it('saves an import sent again under its id once, also when both arrive together, and it can be removed', async () => {
		const {id: ownerId, agent} = await createOwner();
		const importId = randomUUID();

		const together = await Promise.all([
			importFiles(agent, [ARCHIVE], {importId}),
			importFiles(agent, [ARCHIVE], {importId}),
		]);
		const later = await importFiles(agent, [ARCHIVE], {importId});

		expect([...together, later].map(({status}) => status)).toEqual([201, 201, 201]);
		expect(together[0].body).toMatchObject({id: importId, rowsAdded: 7});
		expect(together[1].body).toEqual(together[0].body);
		expect(later.body).toEqual(together[0].body);
		const {body: list} = await agent.get('/bank-imports').expect(200);
		expect((list as BankImportList).imports.map(({id}) => id)).toEqual([importId]);
		expect(await ownerRows(ownerId)).toHaveLength(7);

		await agent.delete(`/bank-imports/${importId}`).set('Origin', ORIGIN).expect(204);
		expect(await ownerRows(ownerId)).toHaveLength(0);
	});

	it('finds own transfers for an import whose first request stopped after saving, once it is sent again', async () => {
		const {id: ownerId, agent} = await createOwner();
		const importId = randomUUID();
		const transfer = (party: 'Cdtr' | 'Dbtr', iban: string) =>
			`<TxDtls><RltdPties><${party}><Nm>Example Holder</Nm></${party}><${party}Acct><Id><IBAN>${iban}</IBAN></Id></${party}Acct></RltdPties></TxDtls>`;
		const files = [
			Buffer.from(
				camt053([
					{iban: EXAMPLE_IBAN, entries: [{amount: '250.00', details: transfer('Cdtr', OTHER_EXAMPLE_IBAN)}]},
					{
						iban: OTHER_EXAMPLE_IBAN,
						entries: [{amount: '250.00', indicator: 'CRDT', details: transfer('Dbtr', EXAMPLE_IBAN)}],
					},
				]),
			),
		];
		const evidence = async () => (await ownerRows(ownerId)).map(({ownTransferEvidence}) => ownTransferEvidence);
		await importFiles(agent, files, {importId}).expect(201);
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures and direct writes store only what the route can't: here the rows as a request that stopped before its refresh leaves them.
		await importTables().transactions.update(
			{importId},
			{ownTransferEvidence: null, ownTransferCounterpartId: null},
		);
		expect(await evidence()).toEqual([null, null]);

		await importFiles(agent, files, {importId}).expect(201);

		expect(await evidence()).toEqual(['IBAN', 'IBAN']);
	});

	it("refuses the id of another owner's import, saving nothing", async () => {
		const {agent} = await createOwner();
		const other = await createOwner();
		const importId = randomUUID();
		await importFiles(agent, [ARCHIVE], {importId}).expect(201);

		await importFiles(other.agent, [ARCHIVE], {importId}).expect(404, refusal(404, 'import_not_found'));

		expect(await fileConnection(other.id)).toBeNull();
	});

	it.each([
		['no UUID', 'first'],
		['a UUID of another version', '018f3c1e-7a5b-7c3d-8e9f-0123456789ab'],
	])('refuses an import id that is %s', async (_, importId) => {
		const {id: ownerId, agent} = await createOwner();

		await importFiles(agent, [ARCHIVE], {importId}).expect(400);

		expect(await fileConnection(ownerId)).toBeNull();
	});

	it('gives two simultaneous first drops one imported-files connection', async () => {
		const {id: ownerId, agent} = await createOwner();

		const [archive, other] = await Promise.all([
			importFiles(agent, [ARCHIVE]),
			importFiles(agent, [OTHER_STATEMENT]),
		]);

		expect([archive.status, other.status]).toEqual([201, 201]);
		expect(await importTables().connections.countBy({accountId: ownerId, provider: 'file'})).toBe(1);
		expect(await ownerRows(ownerId)).toHaveLength(9);
	});

	it('records an account two statements of a drop are sent to once', async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(
			agent,
			{iban: 'FR1420041010050500013M02606'},
			{bankName: 'Example Bank FR'},
		);

		const together = await importFiles(agent, [
			BANK_CODE_OTHER_ROWS_OFX,
			revolutStatement([['2026-10-27', '-7.00', 'EUR']]),
		])
			.field('accountChoices', JSON.stringify({'Example Bank FR:EUR': account.id, 'Revolut:EUR': account.id}))
			.expect(201);

		expect(together.body).toMatchObject({rowsAdded: 7, accounts: [{id: account.id, created: false}]});
		expect(together.body.accounts).toHaveLength(1);
		expect((await importTables().imports.findOneByOrFail({id: together.body.id})).bankAccountIds).toEqual([
			account.id,
		]);
	});

	it.each([
		['before', '2026-10-05'],
		['after', '2026-10-27'],
	])(
		'records on an account without a bank the strongest bank of every statement a drop sends to it, with the named one %s the one stating a BIC',
		async (_order, namedDay) => {
			const {agent} = await createOwner();
			const first = await importFiles(agent, [
				localAccountStatement(null, [debit('1.00', '2026-10-01', 'Example Shop')]),
			]).expect(201);
			const [account] = (first.body as BankImportSummary).accounts;

			const together = await importFiles(agent, [
				revolutStatement([[namedDay, '-7.00', 'EUR']]),
				localAccountStatement('EXMPDEFF', [debit('2.00', '2026-10-20', 'Example Shop')]),
			])
				.field('accountChoices', JSON.stringify({'Revolut:EUR': account.id}))
				.expect(201);

			expect(together.body).toMatchObject({accounts: [{id: account.id, created: false}]});
			expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
				bankIdentity: 'name:revolut',
			});
		},
	);

	it("reads each imported account a few times per drop, however many of the owner's accounts its statements reach", async () => {
		const {agent} = await createOwner();
		const count = 24;
		const statement = Buffer.from(
			camt053(
				Array.from({length: count}, (_, index) => ({
					iban: exampleNlIban(index + 1),
					sequence: '1',
					entries: [
						{amount: '1.00', reference: `MANY-${index}`, bookingDate: '2026-03-05', info: 'Example Shop'},
					],
				})),
			),
		);
		const first = await countAccountReads(() => importFile(agent, statement));
		const again = await countAccountReads(() => importFile(agent, statement));

		expect(first.reply.body).toMatchObject({rowsAdded: count});
		expect(again.reply.body).toMatchObject({rowsAdded: 0});
		expect(first.reads).toBeLessThanOrEqual(4 * count);
		expect(again.reads).toBeLessThanOrEqual(4 * count);
	});

	it('lists an import that recorded an account twice with that account once', async () => {
		const {agent} = await createOwner();
		const imported = (await importFile(agent, STATEMENT_FILES[0])).body as BankImportSummary;
		const [account] = imported.accounts;
		await importTables().imports.update(imported.id, {bankAccountIds: [account.id, account.id]});

		const listed = (await agent.get('/bank-imports').expect(200)).body as BankImportList;

		expect(listed.imports.find(({id}) => id === imported.id)?.accounts).toEqual([account]);
	});

	it.each([
		{
			name: 'a file that is not a statement',
			files: () => [ARCHIVE, Buffer.from('Example notes\nmore notes\n')],
			status: 415,
			code: 'unsupported_format',
			message:
				"Can't read this file. It isn't a statement format that can be imported. Download the statement from your bank as CSV, CAMT.053, MT940, OFX or an Excel .xlsx file instead. Nothing was imported.",
			file: 2,
		},
		{
			name: 'a table in no layout Wisp knows',
			files: () => [ARCHIVE, Buffer.from('Date,Amount\n2026-03-02,1.00\n')],
			status: 422,
			code: 'layout_unknown',
			message:
				"This file's layout isn't known yet. Try another export format from your bank, such as CAMT.053 or MT940. Nothing was imported.",
			file: 2,
		},
		{
			name: 'an old Excel file protected with a password',
			files: () => [PASSWORD_PROTECTED_XLS],
			status: 415,
			code: 'legacy_xls_not_supported',
			message:
				"Can't open this file. It is protected with a password, was made with a very old version of Excel or isn't an Excel file. Download the statement as CAMT.053, MT940, CSV or an Excel .xlsx file instead. Nothing was imported.",
			file: 1,
		},
		{
			name: 'a PDF statement',
			files: () => [ARCHIVE, Buffer.from('%PDF-1.7\nDate,Amount\n2026-03-02,1.00\n%%EOF\n')],
			status: 415,
			code: 'pdf_not_supported',
			message:
				"PDF statements can't be read yet. Download the statement from your bank as CSV, CAMT.053, MT940, OFX or an Excel .xlsx file instead. Nothing was imported.",
			file: 2,
		},
		{
			name: "a file with a bank's CSV header whose dates are written another way",
			files: () => [ARCHIVE, Buffer.from(ING_CSV.toString('utf8').replace('"20260305"', '"05-03-2026"'))],
			status: 422,
			code: 'layout_not_recognized',
			message:
				"This file doesn't look the way your bank's exports usually do. Try exporting it again, or use CAMT.053 or MT940 if your bank offers them. Nothing was imported.",
			file: 2,
			layout: 'ing-nl',
		},
		{
			name: 'XML that declares entities',
			files: () => [
				Buffer.from(
					camt053([{entries: [{amount: '1.00', info: '&a;'}]}]).replace(
						'<?xml version="1.0" encoding="UTF-8"?>',
						'<?xml version="1.0"?><!DOCTYPE Document [<!ENTITY a "example">]>',
					),
				),
			],
			status: 422,
			code: 'parse_failed',
			message:
				"This file couldn't be read. It may be incomplete or protected with a password. Download it again from your bank. Nothing was imported.",
			file: 1,
		},
		{
			name: 'an archive that unpacks past the limit',
			files: () => [
				createZip([
					{
						name: 'statement.xml',
						content: Buffer.alloc(0),
						deflated: deflateRawSync(Buffer.alloc(60 * 1024 * 1024)),
						declaredSize: 100,
					},
				]),
			],
			status: 413,
			code: 'archive_too_large',
			message: 'This file is too large. Export shorter periods and import them together. Nothing was imported.',
			file: 1,
		},
		{
			name: 'a file over 10 MB',
			files: () => [ARCHIVE, Buffer.alloc(10 * 1024 * 1024 + 1, 0x20)],
			status: 413,
			code: 'file_too_large',
			message:
				'This file is too large. A file can be at most 10 MB. Export shorter periods and import them together. Nothing was imported.',
			beforeReading: true,
			file: 2,
		},
		{
			name: 'files under 10 MB each that are over 25 MB together',
			files: () => Array.from({length: 3}, () => Buffer.alloc(9 * 1024 * 1024, 0x20)),
			status: 413,
			code: 'drop_too_large',
			message:
				'These files are too large together. One import can be at most 25 MB. Import them in smaller batches. Nothing was imported.',
			beforeReading: true,
			file: null,
		},
		{
			name: 'more than 20 files',
			files: () => Array.from({length: 21}, () => ARCHIVE),
			status: 422,
			code: 'too_many_files',
			message:
				'Too many files at once. One import can hold 20 files. Import them in smaller batches. Nothing was imported.',
			beforeReading: true,
			file: null,
		},
	])('refuses $name and imports nothing', async ({files, status, code, file, layout, message, beforeReading}) => {
		const {id: ownerId, agent} = await createOwner();

		const response = await importFiles(agent, files(), {bankId: 'ing-nl'}).expect(status);

		expect(response.body).toMatchObject({code, file, message});
		expect(response.body.layout).toBe(layout);
		expect(await fileConnection(ownerId)).toBeNull();
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
		expect(await missesOf(ownerId)).toEqual(
			beforeReading ? [] : [{bankId: 'ing-nl', outcome: 'refused', refusalCode: code}],
		);
	});
});
