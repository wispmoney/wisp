import type {BankImportPreview, BankImportSummary} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {In} from 'typeorm';

import {LayoutAnswer} from '@modules/file-import/mapper/layout-mapper.contract';

import {
	CamtEntry,
	EXAMPLE_IBAN,
	OTHER_EXAMPLE_IBAN,
	camt053,
	exampleAccountsStatement,
	exampleNlIban,
} from '../../fixtures/statement-file.fixture';
import {enableFileImportMapperE2e} from '../../setup/e2e.setup';
import {addBankAccount, fileConnection, importTables, ownerRows} from '../../utils/bank-import-data';
import {ARCHIVE, CAMT_FILES, MT940_FILE, REVOLUT_CSV, TXT_FILE} from '../../utils/bank-import-files';
import {bookedPayment, openDeliveringBank} from '../../utils/bank-sync-utils';
import {importFile, importFiles, sendFiles} from '../../utils/import-utils';
import {saveLayout} from '../../utils/layout-proposal-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';

enableFileImportMapperE2e();

describe('Bank import preview', () => {
	jest.setTimeout(60_000);

	const previewFiles = (agent: TestAgent, files: Buffer[], fields: Record<string, string> = {}) =>
		sendFiles(agent, '/bank-imports/preview', files, fields);

	async function written(ownerId: string) {
		const {connections, bankAccounts, imports, doubtfulRows, misses} = importTables();
		const ownImports = await imports.findBy({accountId: ownerId});
		return {
			connections: await connections.countBy({accountId: ownerId}),
			accounts: await bankAccounts.countBy({bankConnection: {accountId: ownerId}}),
			transactions: (await ownerRows(ownerId)).length,
			imports: ownImports.length,
			doubtfulRows: await doubtfulRows.countBy({importId: In(ownImports.map(({id}) => id))}),
			misses: await misses.countBy({accountId: ownerId}),
		};
	}

	it('refuses the preview of a drop that would make more than 100 imported accounts, writing nothing, and previews one into accounts Wisp already has', async () => {
		const {id: ownerId, agent} = await createOwner();
		const upTo = (count: number) => exampleAccountsStatement(Array.from({length: count}, (_, index) => index + 1));
		await importFiles(agent, [upTo(99)]).expect(201);
		const oneMore = exampleAccountsStatement([1, 100]);
		expect((await previewFiles(agent, [oneMore]).expect(200)).body.accounts).toHaveLength(2);

		await importFile(agent, oneMore);
		const before = await written(ownerId);
		const refused = await previewFiles(agent, [exampleAccountsStatement([1, 101])]).expect(409);
		expect(refused.body).toMatchObject({
			code: 'account_limit_reached',
			message:
				"Couldn't add more than 100 imported accounts. That's the most you can have. Remove accounts you no longer need on Accounts, then import again. Nothing was imported.",
		});
		expect(await written(ownerId)).toEqual(before);

		await addBankAccount(agent, {iban: exampleNlIban(102)}, {statementFiles: true});
		expect((await previewFiles(agent, [upTo(100)]).expect(200)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 100,
		});
	});

	it("lists the accounts a drop would create or write to, with their rows and days, writing nothing, and the archive's import goes to the account it listed", async () => {
		const {id: ownerId, agent} = await createOwner();
		const nothing = await written(ownerId);

		const preview = await previewFiles(agent, [ARCHIVE, REVOLUT_CSV], {bankId: 'abn-amro'}).expect(200);
		expect(preview.body).toEqual({
			rowCount: expect.any(Number),
			rowsAdded: expect.any(Number),
			rowsAlreadyPresent: 0,
			rowsDoubtful: 0,
			rowsNotInBank: 0,
			dateFrom: '2026-03-01',
			dateTo: '2026-03-05',
			accounts: [
				{
					id: null,
					name: 'NL91 ABNA 0417 1643 00',
					alias: null,
					details: null,
					cashAccountType: null,
					maskedIdentifier: null,
					currency: 'EUR',
					bankName: null,
					imported: true,
					rowCount: 7,
					rowsAdded: 7,
					rowsAlreadyPresent: 0,
					rowsDoubtful: 0,
					rowsNotInBank: 0,
					dateFrom: '2026-03-02',
					dateTo: '2026-03-04',
				},
				expect.objectContaining({
					id: null,
					name: 'Revolut EUR',
					currency: 'EUR',
					bankName: 'Revolut',
					imported: true,
				}),
				expect.objectContaining({
					id: null,
					name: 'Revolut RON',
					currency: 'RON',
					bankName: 'Revolut',
					imported: true,
				}),
			],
		});
		const {rowCount, rowsAdded, accounts: found} = preview.body as BankImportPreview;
		expect(rowCount).toBe(found.reduce((total, account) => total + account.rowCount, 0));
		expect(rowsAdded).toBe(rowCount);
		expect(await written(ownerId)).toEqual(nothing);

		const imported = await importFiles(agent, [ARCHIVE], {bankId: 'abn-amro'}).expect(201);
		const [account] = (imported.body as BankImportSummary).accounts;
		expect(account).toMatchObject({name: 'NL91 ABNA 0417 1643 00', created: true});
		await agent
			.patch(`/bank-connections/${(await fileConnection(ownerId))!.id}/accounts/${account.id}`)
			.set('Origin', ORIGIN)
			.send({alias: 'Example current account', bankName: 'Example Bank'})
			.expect(200);

		const after = await written(ownerId);
		const again = await previewFiles(agent, [ARCHIVE]).expect(200);
		expect(again.body).toEqual({
			rowCount: 7,
			rowsAdded: 0,
			rowsAlreadyPresent: 7,
			rowsDoubtful: 0,
			rowsNotInBank: 0,
			dateFrom: '2026-03-02',
			dateTo: '2026-03-04',
			accounts: [
				{
					id: account.id,
					name: 'NL91 ABNA 0417 1643 00',
					alias: 'Example current account',
					details: null,
					cashAccountType: null,
					maskedIdentifier: null,
					currency: 'EUR',
					bankName: 'Example Bank',
					imported: true,
					rowCount: 7,
					rowsAdded: 0,
					rowsAlreadyPresent: 7,
					rowsDoubtful: 0,
					rowsNotInBank: 0,
					dateFrom: '2026-03-02',
					dateTo: '2026-03-04',
				},
			],
		} satisfies BankImportPreview);
		expect(await written(ownerId)).toEqual(after);
	});

	it("finds the synced account a statement names, and only the owner's", async () => {
		const {agent} = await createOwner();
		const synced = await addBankAccount(agent, {iban: EXAMPLE_IBAN}, {bankName: 'Example Bank'});
		const other = await createOwner();

		const preview = await previewFiles(agent, [ARCHIVE]).expect(200);
		expect((preview.body as BankImportPreview).accounts).toEqual([
			expect.objectContaining({id: synced.id, bankName: 'Example Bank', imported: false, rowCount: 7}),
		]);

		const nothing = await written(other.id);
		const theirs = await previewFiles(other.agent, [ARCHIVE]).expect(200);
		expect((theirs.body as BankImportPreview).accounts).toEqual([
			expect.objectContaining({id: null, imported: true}),
		]);
		const named = await previewFiles(other.agent, [ARCHIVE], {bankAccountId: synced.id}).expect(422);
		expect(named.body).toMatchObject({code: 'target_account_mismatch', file: null});
		expect(await written(other.id)).toEqual(nothing);
	});

	async function syncedHousehold() {
		const {id: ownerId, agent} = await createOwner();
		const synced = await addBankAccount(
			agent,
			{
				iban: EXAMPLE_IBAN,
				syncCoveredFrom: '2026-09-01',
				syncCoveredThrough: '2026-11-15',
				transactions: [
					{amount: '-20.00', bookingDate: '2026-10-06'},
					{amount: '-30.00', bookingDate: '2026-12-04', entryReference: 'BANK-2'},
				],
			},
			{bankName: 'Example Bank'},
		);
		const file = Buffer.from(
			camt053([
				{
					iban: EXAMPLE_IBAN,
					entries: [
						camtDebit('-20.00', '2026-10-06', 'FILE-1'),
						camtDebit('-8.00', '2026-10-05', 'FILE-2'),
						camtDebit('-12.00', '2026-12-03', 'FILE-3'),
						camtDebit('-30.00', '2026-12-04', 'FILE-4'),
						camtDebit('-6.00', '2026-12-05', 'FILE-5'),
					],
				},
			]),
		);
		return {ownerId, agent, synced, file};
	}

	it('says per account how many rows the import adds, finds in Wisp, asks about and leaves out as the bank never sent them, as its receipt counts them, writing nothing', async () => {
		const {ownerId, agent, synced, file} = await syncedHousehold();
		const repeat = Buffer.from(
			camt053([
				{
					iban: EXAMPLE_IBAN,
					entries: [camtDebit('-12.00', '2026-12-03', 'FILE-3'), camtDebit('-6.00', '2026-12-05')],
				},
			]),
		);
		const nothing = await written(ownerId);

		const preview = (await previewFiles(agent, [file, repeat]).expect(200)).body as BankImportPreview;
		const counts = {rowsAdded: 2, rowsAlreadyPresent: 3, rowsDoubtful: 1, rowsNotInBank: 1};
		expect(preview).toMatchObject(counts);
		expect(preview.accounts).toEqual([expect.objectContaining({id: synced.id, ...counts})]);
		expect(await written(ownerId)).toEqual(nothing);

		const summary = (await importFiles(agent, [file, repeat]).expect(201)).body as BankImportSummary;
		expect(summary).toMatchObject(counts);
	});

	it('counts a payment a bank update stored between the preview and the import as new, and the receipt finds it in Wisp', async () => {
		const {agent, synced, file} = await syncedHousehold();
		const preview = (await previewFiles(agent, [file]).expect(200)).body as BankImportPreview;
		expect(preview).toMatchObject({rowsAdded: 2, rowsAlreadyPresent: 1});

		const bank = await openDeliveringBank(synced.connectionId);
		bank.deliver(synced.id, [bookedPayment('example-1', '12.00', '2026-12-03', 'Example Shop')], {
			unparseableCount: 1,
		});
		expect(await bank.sync()).toMatchObject({status: 'PARTIAL'});

		const summary = (await importFile(agent, file)).body as BankImportSummary;
		expect(summary).toMatchObject({rowsAdded: 1, rowsAlreadyPresent: 2, rowsDoubtful: 1, rowsNotInBank: 1});
	});

	it('refuses a file it cannot read as the import does, with the same code and file, writing only the miss of the bank picked', async () => {
		const {id: ownerId, agent} = await createOwner();
		const nothing = await written(ownerId);
		const refused = await previewFiles(agent, [ARCHIVE, Buffer.from('Example notes\nmore notes\n')], {
			bankId: 'ing-nl',
		}).expect(415);
		expect(refused.body).toMatchObject({code: 'unsupported_format', file: 2});
		expect(await written(ownerId)).toEqual({...nothing, misses: 1});
		expect(await importTables().misses.findOneByOrFail({accountId: ownerId})).toMatchObject({
			bankId: 'ing-nl',
			outcome: 'refused',
			refusalCode: 'unsupported_format',
		});
	});

	it('refuses a drop with no files', async () => {
		const {agent} = await createOwner();
		await previewFiles(agent, []).expect(400);
	});

	it('counts a payment that several export formats state once, as the import adds it once', async () => {
		const {agent} = await createOwner();
		const drop = [TXT_FILE, MT940_FILE, ...CAMT_FILES];
		const preview = (await previewFiles(agent, drop).expect(200)).body as BankImportPreview;
		expect(preview.rowCount).toBe(8);
		expect(preview.accounts).toHaveLength(1);
		expect(preview.accounts[0]).toMatchObject({id: null, rowCount: 8, rowsAdded: 8, rowsAlreadyPresent: 16});

		const summary = (await importFiles(agent, drop).expect(201)).body as BankImportSummary;
		expect(summary).toMatchObject({rowsParsed: 24, rowsAdded: 8, rowsAlreadyPresent: 16});
	});

	async function previewThenImport(agent: TestAgent, drop: Buffer[], fields: Record<string, string> = {}) {
		const preview = (await previewFiles(agent, drop, fields).expect(200)).body as BankImportPreview;
		const summary = (await sendFiles(agent, '/bank-imports', drop, fields).expect(201)).body as BankImportSummary;
		expect(preview.accounts).toHaveLength(1);
		expect(summary.accounts).toHaveLength(1);
		const {rowsAdded, rowsAlreadyPresent, rowsDoubtful, rowsNotInBank} = summary;
		expect(preview.accounts[0]).toMatchObject({rowsAdded, rowsAlreadyPresent, rowsDoubtful, rowsNotInBank});
		return {account: preview.accounts[0], summary};
	}

	it("counts the rows the import adds to a synced account the statements name, keeping the references between the drop's own formats", async () => {
		const {agent} = await createOwner();
		const synced = await addBankAccount(agent, {iban: EXAMPLE_IBAN}, {bankName: 'Example Bank'});
		const payments = Array.from({length: 20}, (_, index) => ({
			day: `2026-10-${String(index + 1).padStart(2, '0')}`,
			amount: `-${index + 11}.00`,
		}));
		const camt = Buffer.from(
			camt053([
				{
					iban: EXAMPLE_IBAN,
					entries: payments.map(({day, amount}, index) => camtDebit(amount, day, `CAMT-${index + 1}`)),
				},
			]),
		);
		const mt940 = mt940Statement(EXAMPLE_IBAN, [
			...payments.map(({day, amount}, index) => ({day, amount, reference: `MT-${index + 1}`})),
			{day: '2026-10-02', amount: '-11.00', reference: 'MT-EXTRA'},
		]);

		const {account, summary} = await previewThenImport(agent, [camt, mt940]);

		expect(summary).toMatchObject({rowsAdded: 20, rowsDoubtful: 21, accounts: [{id: synced.id}]});
		expect(account).toMatchObject({id: synced.id, rowCount: 20});
	});

	it('counts the rows the import adds to an account two statements reach under their own matching', async () => {
		const {agent} = await createOwner();
		await addBankAccount(agent, {iban: OTHER_EXAMPLE_IBAN}, {bankName: 'Example Bank'});
		const earlier = await importFiles(agent, [
			Buffer.from(camt053([{iban: EXAMPLE_IBAN, entries: [camtDebit('-5.00', '2026-01-05', 'CAMT-JAN')]}])),
		]).expect(201);
		const [fileAccount] = (earlier.body as BankImportSummary).accounts;

		const payments = Array.from({length: 5}, (_, index) => ({
			day: `2026-10-0${index + 5}`,
			amount: `-${index + 21}.00`,
		}));
		const camt = Buffer.from(
			camt053([
				{
					iban: EXAMPLE_IBAN,
					entries: [
						...payments.map(({day, amount}, index) => camtDebit(amount, day, `CAMT-${index + 1}`)),
						camtDebit('-21.00', '2026-10-06', 'CAMT-EXTRA'),
					],
				},
			]),
		);
		const mt940 = mt940Statement('37040044/0532013000', [
			...payments.map(({day, amount}, index) => ({day, amount, reference: `MT-${index + 1}`})),
			{day: '2026-10-07', amount: '-22.00', reference: 'MT-EXTRA'},
		]);

		const {account, summary} = await previewThenImport(agent, [camt, mt940], {
			accountChoices: JSON.stringify({'Example Bank:EUR': fileAccount.id}),
		});

		expect(summary).toMatchObject({rowsAdded: 7, accounts: [{id: fileAccount.id}]});
		expect(account).toMatchObject({id: fileAccount.id, rowCount: 7});
	});

	it('counts the rows the import adds to the one new account of a bank two statements spell differently', async () => {
		const {agent} = await createOwner();
		const answer: LayoutAnswer = {
			bankName: null,
			dateFormat: 'YYYY-MM-DD',
			bookingDate: 0,
			valueDate: null,
			transactionDate: null,
			pending: null,
			amount: {kind: 'signed', column: 1},
			decimalMark: '.',
			thousandsSeparator: null,
			currency: {column: 2},
			balance: null,
			counterpartyName: null,
			counterpartyAccount: null,
			description: [3],
			account: null,
		};
		const card = Buffer.from(
			[
				'Date,Amount,Currency,Description,Linked account',
				...['-4.10', '-7.20', '-3.30'].map(
					(amount, index) => `2026-10-0${index + 2},${amount},EUR,Example Shop,${EXAMPLE_IBAN}`,
				),
				'',
			].join('\n'),
		);
		const statement = Buffer.from(
			[
				'Booked;Amount;Currency;Details',
				'2026-10-04;-3.30;EUR;Example Shop',
				'2026-10-05;-9.40;EUR;Example Shop',
				'',
			].join('\n'),
		);
		await saveLayout(agent, card, {...answer, account: {column: 4}}, {bankName: 'EXAMPLE BANK'});
		await saveLayout(agent, statement, answer, {bankName: 'Example Bank'});

		const {account, summary} = await previewThenImport(agent, [card, statement], {
			accountChoices: JSON.stringify({'EXAMPLE BANK:EUR': 'new'}),
		});

		expect(summary).toMatchObject({rowsAdded: 4, accounts: [{name: 'EXAMPLE BANK EUR', created: true}]});
		expect(account).toMatchObject({id: null, name: 'EXAMPLE BANK EUR', rowCount: 4});
	});

	it("counts the rows the import adds when an earlier format's reference recurs outside the later format's days", async () => {
		const {agent} = await createOwner();
		const camt = Buffer.from(
			camt053([
				{
					iban: EXAMPLE_IBAN,
					entries: [camtDebit('-12.00', '2026-08-03', 'REF-R'), camtDebit('-40.00', '2026-10-05', 'REF-R')],
				},
			]),
		);
		const mt940 = mt940Statement(EXAMPLE_IBAN, [
			{day: '2026-10-06', amount: '-40.00', reference: 'REF-R'},
			{day: '2026-10-07', amount: '-40.00', reference: 'REF-Q'},
		]);

		const {account, summary} = await previewThenImport(agent, [camt, mt940]);

		expect(summary).toMatchObject({rowsAdded: 3, rowsMatchedByReference: 1, rowsDoubtful: 0});
		expect(account).toMatchObject({id: null, rowCount: 3});
	});

	it("counts the rows the import adds when a later format's look-alikes meet an earlier format's in stored order", async () => {
		const {agent} = await createOwner();
		const camt = Buffer.from(
			camt053([
				{
					iban: EXAMPLE_IBAN,
					entries: [camtDebit('-10.00', '2026-10-05', 'REF-R'), camtDebit('-10.00', '2026-10-05')],
				},
			]),
		);
		const mt940 = mt940Statement(EXAMPLE_IBAN, [
			{day: '2026-10-05', amount: '-10.00', reference: 'NONREF'},
			{day: '2026-10-05', amount: '-10.00', reference: 'REF-S'},
			{day: '2026-10-06', amount: '-10.00', reference: 'REF-T'},
		]);

		const {account, summary} = await previewThenImport(agent, [camt, mt940]);

		expect(summary).toMatchObject({rowsAdded: 2, rowsDoubtful: 2});
		expect(account).toMatchObject({id: null, rowCount: 2});
	});
});

function camtDebit(amount: string, bookingDate: string, reference?: string): CamtEntry {
	return {amount: amount.replace('-', ''), indicator: 'DBIT', bookingDate, reference, info: 'Example Shop'};
}

function mt940Statement(account: string, rows: Array<{day: string; amount: string; reference: string}>): Buffer {
	const cents = (amount: string) => Math.round(Number(amount) * 100);
	const money = (value: number) => (Math.abs(value) / 100).toFixed(2).replace('.', ',');
	const short = (day: string) => day.slice(2).replaceAll('-', '');
	const closing = rows.reduce((total, {amount}) => total + cents(amount), 100_000);
	return Buffer.from(
		[
			':20:EXAMPLE-1',
			`:25:${account}`,
			':28C:1/1',
			`:60F:C${short(rows[0].day)}EUR1000,00`,
			...rows.flatMap(({day, amount, reference}) => [
				`:61:${short(day)}${short(day).slice(2)}D${money(cents(amount))}NTRFNONREF//${reference}`,
				':86:Example Shop',
			]),
			`:62F:C${short(rows.at(-1)!.day)}EUR${money(closing)}`,
			'-',
			'',
		].join('\r\n'),
	);
}
