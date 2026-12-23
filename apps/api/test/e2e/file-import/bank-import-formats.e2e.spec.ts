import {type BankImportSummary, OTHER_BANK_ID} from '@wisp/contracts';
import {In} from 'typeorm';

import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {
	addBankAccount,
	balanceFields,
	importTables,
	listedValues,
	missesOf,
	ownerRows,
	removeImport,
	rowContent,
} from '../../utils/bank-import-data';
import {
	CAMT_FILES,
	CROSS_NUMBERING_CAMT,
	CROSS_NUMBERING_MT940,
	MARCH_ROWS,
	MT940_FILE,
	OFX_FILE,
	RABOBANK_CSV,
	REVOLUT_CSV,
	REVOLUT_XLSX,
	TXT_FILE,
} from '../../utils/bank-import-files';
import {bookedPayment, openDeliveringBank} from '../../utils/bank-sync-utils';
import {loadImportFile, statementFile} from '../../utils/import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';

enableFileImportE2e();

describe('Bank import formats', () => {
	jest.setTimeout(60_000);

	it("imports one account's rows once when its TXT and MT940 exports follow its CAMT.053 files", async () => {
		const camtFirst = await createOwner();
		expect((await importFiles(camtFirst.agent, CAMT_FILES).expect(201)).body).toMatchObject({
			format: 'camt053',
			rowsAdded: 8,
		});
		// apps/api/docs/file-import-formats.md, "Statement file formats": an ABN AMRO MT940 entry without an entry date is booked on the statement's date.
		for (const [file, format, dateFrom] of [
			[TXT_FILE, 'abnAmroTxt', '2026-03-01'],
			[MT940_FILE, 'mt940', '2026-03-02'],
		] as const) {
			const again = await importFile(camtFirst.agent, file);
			expect(again.body).toMatchObject({
				format,
				rowsParsed: 8,
				rowsAdded: 0,
				rowsAlreadyPresent: 8,
				rowsMatchedByBalance: 8,
				rowsDoubtful: 0,
				dateFrom,
				dateTo: '2026-03-05',
			});
		}
		expect(await ownerRows(camtFirst.id)).toHaveLength(8);
	});

	const recordedBank = async (summary: BankImportSummary) =>
		(await importTables().bankAccounts.findOneByOrFail({id: summary.accounts[0].id})).bankIdentity;

	it("imports one account's rows once when its CAMT.053 files follow its TXT export", async () => {
		const txtFirst = await createOwner();
		expect((await importFile(txtFirst.agent, TXT_FILE)).body).toMatchObject({rowsAdded: 8});
		const camtAfter = await importFiles(txtFirst.agent, CAMT_FILES).expect(201);
		expect(camtAfter.body).toMatchObject({rowsAdded: 0, rowsAlreadyPresent: 8, rowsDoubtful: 0});
		expect(await ownerRows(txtFirst.id)).toHaveLength(8);
		expect(await recordedBank(camtAfter.body)).toBe('name:abn amro');
	});

	it("imports one account's rows once from its CAMT.053, MT940 and TXT exports dropped together, as its CAMT.053 files alone store them", async () => {
		const camtOnly = await createOwner();
		await importFiles(camtOnly.agent, CAMT_FILES).expect(201);
		const camtRows = await ownerRows(camtOnly.id);
		const allAtOnce = await createOwner();
		const mixed = await importFiles(allAtOnce.agent, [TXT_FILE, MT940_FILE, ...CAMT_FILES]).expect(201);
		expect(mixed.body).toMatchObject({
			format: 'mixed',
			filesCount: 6,
			rowsParsed: 24,
			rowsAdded: 8,
			rowsAlreadyPresent: 16,
			rowsDoubtful: 0,
		});
		expect((await ownerRows(allAtOnce.id)).map(rowContent)).toEqual(camtRows.map(rowContent));
		expect(await recordedBank(mixed.body)).toBe('name:abn amro');
	});

	it('matches the MT940 export of rows a CAMT.053 file added under other references, and asks about a row whose reference changed', async () => {
		const otherNumbering = await createOwner();
		const camtImport = await importFile(otherNumbering.agent, CROSS_NUMBERING_CAMT);
		expect(camtImport.body).toMatchObject({rowsAdded: 10});
		const mt940Import = await importFile(otherNumbering.agent, CROSS_NUMBERING_MT940);
		expect(mt940Import.body).toMatchObject({
			rowsParsed: 10,
			rowsAdded: 0,
			rowsAlreadyPresent: 10,
			rowsDoubtful: 0,
			accounts: [{id: camtImport.body.accounts[0].id, created: false}],
		});
		const fileAccountId = camtImport.body.accounts[0].id as string;
		expect(
			await importTables().transactions.find({
				where: {bankAccountId: fileAccountId},
				select: {statementNumbering: true},
			}),
		).toEqual(Array.from({length: 10}, () => ({statementNumbering: 'camt053'})));
		await removeImport(otherNumbering.agent, mt940Import.body.id);
		expect(await importTables().transactions.countBy({bankAccountId: fileAccountId})).toBe(10);

		const changed = Buffer.from(
			CROSS_NUMBERING_CAMT.toString('utf8').replace('ING202610050002', 'ING202610059999'),
		);
		expect((await importFile(otherNumbering.agent, changed)).body).toMatchObject({
			rowsAdded: 0,
			rowsDoubtful: 1,
		});
	});

	it('asks about every row when the numbering of the stored references is unknown', async () => {
		const unknownNumbering = await createOwner();
		const unknown = await importFile(unknownNumbering.agent, CROSS_NUMBERING_CAMT);
		await importTables().transactions.update({importId: unknown.body.id}, {statementNumbering: null});
		expect((await importFile(unknownNumbering.agent, CROSS_NUMBERING_MT940)).body).toMatchObject({
			rowsAdded: 0,
			rowsDoubtful: 10,
		});
	});

	it('matches rows by reference across CAMT.053 and MT940 when both files carry the same references', async () => {
		const sameReferences = await createOwner();
		await importFiles(sameReferences.agent, [
			Buffer.from(
				camt053([
					{
						iban: OTHER_EXAMPLE_IBAN,
						entries: [
							{amount: '10.00', bookingDate: '2026-06-01', reference: 'DE-REF-1', info: 'Example Shop'},
							{amount: '20.00', bookingDate: '2026-06-02', reference: 'DE-REF-2', info: 'Example Shop'},
						],
					},
				]),
			),
		]).expect(201);
		const sameReferencesMt940 = [
			':20:EXAMPLE-1',
			`:25:${OTHER_EXAMPLE_IBAN}`,
			':28C:1/1',
			':60F:C260601EUR100,00',
			':61:2606010601D10,00NTRFNONREF//DE-REF-1',
			':86:Example Shop',
			':61:2606020602D20,00NTRFNONREF//DE-REF-2',
			':86:Example Shop',
			':62F:C260602EUR70,00',
			'-',
			'',
		].join('\r\n');
		expect(
			(await importFiles(sameReferences.agent, [Buffer.from(sameReferencesMt940)]).expect(201)).body,
		).toMatchObject({
			rowsAdded: 0,
			rowsMatchedByReference: 2,
			rowsDoubtful: 0,
		});
	});

	it('asks about rows under other references when the files name the account by a local number', async () => {
		const byOtherId = await createOwner();
		const otherId = (file: Buffer) =>
			Buffer.from(
				file
					.toString('utf8')
					.replaceAll('<Id><IBAN>NL69INGB0123456789</IBAN></Id>', '<Id><Othr><Id>0123456789</Id></Othr></Id>')
					.replaceAll(':25:NL69INGB0123456789EUR', ':25:0123456789'),
			);
		expect((await importFiles(byOtherId.agent, [otherId(CROSS_NUMBERING_CAMT)]).expect(201)).body).toMatchObject({
			rowsAdded: 10,
			accounts: [{name: '0123456789'}],
		});
		expect((await importFiles(byOtherId.agent, [otherId(CROSS_NUMBERING_MT940)]).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsDoubtful: 10,
			accounts: [{created: false}],
		});
	});

	it('adds nothing from the MT940 or TXT export of a synced account that holds its rows as bank sync stores them', async () => {
		const {agent} = await createOwner();
		const account = await addBankAccount(agent, {
			iban: EXAMPLE_IBAN,
		});
		const bank = await openDeliveringBank(account.connectionId);
		bank.deliver(
			account.id,
			MARCH_ROWS.map(({bookingDate, valueDate, amount, entryReference, balanceAfterAmount}, index) =>
				bookedPayment(`provider-march-${index}`, amount.replace('-', ''), bookingDate, 'Example Shop', {
					creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
					valueDate,
					entryReference,
					balanceAfterAmount,
					balanceAfterCurrency: 'EUR',
				}),
			),
		);
		expect(await bank.sync()).toEqual({status: 'SUCCEEDED', rowsAdded: 8});

		for (const file of [MT940_FILE, TXT_FILE]) {
			const response = await importFile(agent, file);

			expect(response.body).toMatchObject({
				rowsAdded: 0,
				rowsMatchedByBalance: 8,
				rowsDoubtful: 0,
				accounts: [{id: account.id, created: false}],
			});
		}
		expect(await importTables().transactions.countBy({bankAccountId: account.id})).toBe(8);
	});

	it('imports a Revolut statement into the synced Revolut account of its currency, and into Revolut accounts of their own otherwise', async () => {
		const {agent} = await createOwner();
		const synced = await addBankAccount(
			agent,
			{
				currency: 'EUR',
				transactions: [
					{bookingDate: '2026-03-01', amount: '200.00'},
					{bookingDate: '2026-03-01', amount: '-4.50'},
					{bookingDate: '2026-03-01', amount: '-4.50'},
					{bookingDate: '2026-03-02', amount: '-50.00'},
				],
			},
			{bankName: ' revolut '},
		);

		const response = await importFile(agent, REVOLUT_CSV);

		expect(response.body).toMatchObject({
			format: 'revolutCsv',
			rowsParsed: 9,
			rowsAdded: 5,
			rowsAlreadyPresent: 4,
			rowsMatchedByDate: 4,
			rowsDoubtful: 0,
			accounts: [
				{id: synced.id, name: 'Main account', currency: 'EUR', created: false},
				{id: expect.any(String), name: 'Revolut RON', currency: 'RON', created: true},
			],
		});
		expect(await importTables().imports.findOneByOrFail({id: response.body.id})).toMatchObject({
			bankConnectionId: synced.connectionId,
		});
		const added = await importTables().transactions.find({
			where: {bankAccountId: synced.id, importId: response.body.id},
		});
		expect(added.map(({amount}) => amount).sort()).toEqual(['-20.00000000', '-7.99000000', '25.00000000']);
		const ron = await importTables().bankAccounts.findOneOrFail({
			where: {id: response.body.accounts[1].id},
			relations: {bankConnection: true},
		});
		expect(ron).toMatchObject({providerAccountId: 'file-bank:Revolut:RON', iban: null});
		expect(ron.bankConnection.provider).toBe('file');
		expect(await importTables().transactions.countBy({bankAccountId: ron.id})).toBe(2);

		const other = await createOwner();
		const csv = await importFile(other.agent, REVOLUT_CSV);
		expect(csv.body).toMatchObject({
			rowsAdded: 9,
			accounts: [
				{name: 'Revolut EUR', currency: 'EUR', created: true},
				{name: 'Revolut RON', currency: 'RON', created: true},
			],
		});
		const accountIds = (csv.body as BankImportSummary).accounts.map(({id}) => id);
		expect(
			(await importTables().bankAccounts.findBy({id: In(accountIds)})).map(({bankIdentity}) => bankIdentity),
		).toEqual(['name:revolut', 'name:revolut']);
		const exchange = await importTables().transactions.find({
			where: {bankAccountId: In(accountIds), description: 'Exchanged to RON'},
			order: {currency: 'ASC'},
		});
		expect(exchange.map(({currency, financialEventType}) => [currency, financialEventType])).toEqual([
			['EUR', BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE],
			['RON', BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE],
		]);
		expect(exchange[0].currencyExchangeCounterpartId).toBe(exchange[1].id);
		const xlsx = await importFile(other.agent, REVOLUT_XLSX);
		expect(xlsx.body).toMatchObject({
			format: 'revolutXlsx',
			rowsParsed: 9,
			rowsAdded: 0,
			rowsAlreadyPresent: 9,
			rowsDoubtful: 0,
			accounts: csv.body.accounts.map(({id}: BankImportSummary['accounts'][number]) => ({id, created: false})),
		});
	});

	it('lists a Revolut day whose two rows cancel out newest first, as Revolut lists its rows oldest first', async () => {
		const {agent} = await createOwner();
		const file = statementFile('lt/revolut/csv-one-day-cancelling');

		const response = await importFile(agent, file);

		expect(response.body).toMatchObject({format: 'revolutCsv', rowsAdded: 2});
		expect(await listedValues(agent, 'amount')).toEqual(['-10.00000000', '10.00000000']);
	});

	it('stores the payment message a bank writes after its padding, and adds and asks nothing when the row is stored with the padding and without the message', async () => {
		const {id: ownerId, agent} = await createOwner();
		const {bytes, expected} = loadImportFile('be/ing-be/csv-rewritten');

		const first = await importFile(agent, bytes);

		expect(first.body).toMatchObject({layout: 'ing-be', rowsParsed: 1, rowsAdded: 1});
		const [stored, ...others] = await ownerRows(ownerId);
		expect(others).toEqual([]);
		expect(stored.description).toBe(
			'Virement européen Virement européen De: Lambert Luc Rue du Moulin-Fleuri 33B0005 5027 Beaumont-Bas ' +
				'Belgique IBAN: BE96123990357205 Communication : cotisation club + stage de yoga ' +
				'Info personnelle: 20171128CEC847550037-837175',
		);

		const paddedAndCut = expected!.statements[0].rows[0].description!.slice(0, 500);
		expect(paddedAndCut).not.toContain('Communication');
		await importTables().transactions.update({id: stored.id}, {description: paddedAndCut});

		const again = await importFile(agent, bytes);

		expect(again.body).toMatchObject({rowsParsed: 1, rowsAdded: 0, rowsAlreadyPresent: 1, rowsDoubtful: 0});
		expect((await ownerRows(ownerId)).map(({id, description}) => [id, description])).toEqual([
			[stored.id, paddedAndCut],
		]);
	});

	it("imports a bank CSV export and an OFX statement, recording the format, the layout and the picked bank of each, and a miss for a verified bank's file another reader read", async () => {
		const {id: ownerId, agent} = await createOwner();

		const csv = await importFiles(agent, [RABOBANK_CSV], {bankId: 'rabobank'}).expect(201);

		expect(csv.body).toMatchObject({
			bankId: 'rabobank',
			format: 'csv',
			layout: 'rabobank-nl',
			rowsParsed: 5,
			rowsAdded: 5,
			dateFrom: '2026-03-02',
			dateTo: '2026-03-05',
			accounts: [
				{name: 'NL38 RABO 0300 0000 01', currency: 'EUR', created: true},
				{name: 'NL11 RABO 0300 0000 02', currency: 'EUR', created: true},
			],
			accountsWithoutBalance: [],
		});
		expect(await importTables().imports.findOneByOrFail({id: csv.body.id})).toMatchObject({
			bankId: 'rabobank',
			format: 'csv',
			layout: 'rabobank-nl',
		});
		const [current, savings] = await importTables().bankAccounts.find({
			where: {id: In(csv.body.accounts.map(({id}: {id: string}) => id))},
			order: {iban: 'DESC'},
		});
		expect([current.iban, current.currentBalanceAmount]).toEqual(['NL38RABO0300000001', '3197.51000000']);
		expect([savings.iban, savings.currentBalanceAmount]).toEqual(['NL11RABO0300000002', '5250.00000000']);
		expect(
			(
				await importTables().transactions.find({
					where: {bankAccountId: current.id},
					order: {bookingDate: 'ASC'},
				})
			).map(({amount, balanceAfterAmount, entryReference, counterpartyName}) => [
				amount,
				balanceAfterAmount,
				entryReference,
				counterpartyName,
			]),
		).toEqual([
			['-12.50000000', '987.50000000', null, 'Example Cafe'],
			['-250.00000000', '737.50000000', null, 'Test Persoon'],
			['2500.00000000', '3237.50000000', null, 'Example Employer BV'],
			['-39.99000000', '3197.51000000', null, 'Voorbeeld Café'],
		]);
		const again = await importFiles(agent, [RABOBANK_CSV], {bankId: 'boursobank'}).expect(201);
		expect(again.body).toMatchObject({
			bankId: 'boursobank',
			format: 'csv',
			layout: 'rabobank-nl',
			rowsAdded: 0,
			rowsAlreadyPresent: 5,
		});
		const currentRows = await importTables().transactions.countBy({bankAccountId: current.id});
		const card = await importFiles(agent, [statementFile('nl/rabobank/csv-credit-card')], {
			bankId: 'rabobank',
		}).expect(201);
		expect(card.body).toMatchObject({
			layout: 'rabobank-creditcard',
			rowsAdded: 7,
			accounts: [{name: 'Rabobank EUR', currency: 'EUR', created: true}],
		});
		expect(await importTables().bankAccounts.findOneByOrFail({id: card.body.accounts[0].id})).toMatchObject({
			providerAccountId: 'file-bank:Rabobank:EUR',
			iban: null,
		});
		expect(await importTables().transactions.countBy({bankAccountId: current.id})).toBe(currentRows);

		const bunqDutch = statementFile('nl/bunq/csv-dutch');
		const bunqEnglish = Buffer.from(
			bunqDutch
				.toString('utf8')
				.replace(
					'"Datum","Bedrag","Rekening","Tegenrekening","Naam","Omschrijving"',
					'"Date","Amount","Account","Counterparty","Name","Description"',
				),
		);
		const bunq = await importFiles(agent, [bunqDutch, bunqEnglish], {bankId: OTHER_BANK_ID}).expect(201);
		expect(bunq.body).toMatchObject({
			bankId: OTHER_BANK_ID,
			format: 'mixed',
			layout: null,
			rowsParsed: 6,
			rowsAdded: 3,
			rowsAlreadyPresent: 3,
		});

		const ofx = await importFiles(agent, [OFX_FILE], {bankId: 'ing-nl'}).expect(201);

		expect(ofx.body).toMatchObject({
			bankId: 'ing-nl',
			format: 'ofx',
			layout: null,
			rowsParsed: 3,
			rowsAdded: 3,
			accounts: [{name: 'NL91 ABNA 0417 1643 00', currency: 'EUR', created: true}],
			accountsWithoutBalance: [],
		});
		expect(await importTables().imports.findOneByOrFail({id: ofx.body.id})).toMatchObject({
			format: 'ofx',
			layout: null,
		});
		expect(await balanceFields(ofx.body.accounts[0].id)).toEqual({
			currentBalanceAmount: '1234.56000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-05T00:00:00.000Z'),
		});
		expect(
			(
				await importTables().transactions.find({
					where: {bankAccountId: ofx.body.accounts[0].id},
					order: {bookingDate: 'ASC'},
				})
			).map(({amount, entryReference, counterpartyName}) => [amount, entryReference, counterpartyName]),
		).toEqual([
			['-12.50000000', 'EX-OFX-0001', 'Café Voorbeeld'],
			['150.00000000', 'EX-OFX-0002', 'Test Persoon'],
			['-3.77000000', 'EX-OFX-0003', null],
		]);
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(5);
		expect(await missesOf(ownerId)).toEqual([{bankId: 'ing-nl', outcome: 'other_reader', refusalCode: null}]);
		const miss = await importTables().misses.findOneByOrFail({accountId: ownerId});
		expect(miss.createdAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
	});
});
