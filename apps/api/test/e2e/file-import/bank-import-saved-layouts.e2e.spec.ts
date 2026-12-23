import TestAgent from 'supertest/lib/agent';

import {createOldExcel} from '../../fixtures/old-excel.fixture';
import {createWorkbook, createZip} from '../../fixtures/statement-file.fixture';
import {enableFileImportMapperE2e} from '../../setup/e2e.setup';
import {addBankAccount, importTables, ownerRows} from '../../utils/bank-import-data';
import {debit, localAccountStatement} from '../../utils/bank-import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {
	ANSWER,
	BALANCE_CSV,
	HEADERLESS_CSV,
	OLD_EXCEL,
	TYPOGRAPHIC_MINUS_WORKBOOK,
	WEB_PAGE_TABLE,
	WORKBOOK,
} from '../../utils/layout-answers';
import {confirm, layoutTables, mapLayout, propose, saveLayout} from '../../utils/layout-proposal-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner, storeBankData} from '../../utils/owner';

enableFileImportMapperE2e();

const CARD_ROWS = [
	['Número de tarjeta: Tarjeta Ejemplo (....1111)'],
	['Saldo disponible: 900,00'],
	['Saldo dispuesto: 7,50'],
	['FECHA', 'COMERCIO/CAJERO', 'IMPORTE'],
	[46295, 'PANADERÍA EJEMPLO', -2.5],
	[46296, 'FARMACIA EJEMPLO', -5],
	['Total Crédito', null, -7.5],
];

describe('Bank import with saved layouts', () => {
	jest.setTimeout(60_000);

	async function importAccountWithoutBank(agent: TestAgent): Promise<{id: string}> {
		const statement = localAccountStatement(null, [debit('1.00', '2026-02-02', 'Example Shop')]);
		return (await importFile(agent, statement)).body.accounts[0];
	}

	async function stored(ownerId: string) {
		const amount = (value: string | null) => (value === null ? null : Number(value));
		const accounts = await importTables().bankAccounts.findBy({bankConnection: {accountId: ownerId}});
		return {
			balances: accounts.map(({currentBalanceAmount}) => amount(currentBalanceAmount)),
			rows: (await ownerRows(ownerId))
				.map((row) => [
					row.bookingDate,
					row.valueDate,
					row.description,
					amount(row.amount),
					amount(row.balanceAfterAmount),
				])
				.sort((left, right) => String(left).localeCompare(String(right))),
		};
	}

	it("asks where a saved layout's file goes when the account its IBAN names holds none of its rows, and imports it where the owner chooses", async () => {
		const {id: ownerId, agent} = await createOwner();
		const iban = 'NL86BUNQ2000000001';
		const days = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07'];
		const current = Buffer.from(
			[
				'"Date","Amount","Account","Counterparty","Name","Description"',
				...days.map((day, index) => `"${day}","-${index + 1}0,00","${iban}","","Example Shop","Example"`),
				'',
			].join('\n'),
		);
		const card = (amounts: string[]) =>
			Buffer.from(
				[
					'Linked account,Currency,Card,Date,Amount,Description',
					...days.map((day, index) => `${iban},EUR,9999,${day},${amounts[index]},Example Card Shop`),
					'',
				].join('\n'),
			);
		const cardRows = card(['-4.10', '-7.20', '-3.30', '-9.40', '-2.50', '-8.60']);
		const currentRows = card(['-10.00', '-20.00', '-30.00', '-40.00', '-50.00', '-60.00']);
		const imported = await importFile(agent, current);
		const currentAccount = imported.body.accounts[0];
		await saveLayout(
			agent,
			cardRows,
			{
				...ANSWER.headerless,
				bookingDate: 3,
				amount: {kind: 'signed', column: 4},
				currency: {column: 1},
				description: [5],
				account: {column: 0},
			},
			{bankName: 'Example Card Bank'},
		);

		expect((await importFile(agent, currentRows)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 6,
			accounts: [{id: currentAccount.id, created: false}],
		});

		const refused = await importFiles(agent, [cardRows]).expect(409);

		expect(refused.body).toMatchObject({
			code: 'target_account_unconfirmed',
			accountQuestions: [
				{
					bank: 'Example Card Bank',
					currency: 'EUR',
					candidates: [{bankAccountId: currentAccount.id, imported: true}],
					newAccount: true,
				},
			],
		});
		expect(await importTables().transactions.countBy({bankAccountId: currentAccount.id})).toBe(6);

		const chosen = await importFiles(agent, [cardRows])
			.field('accountChoices', JSON.stringify({'Example Card Bank:EUR': 'new'}))
			.expect(201);

		expect(chosen.body).toMatchObject({rowsAdded: 6, accounts: [{name: 'Example Card Bank EUR', created: true}]});
		expect(await importTables().bankAccounts.findOneByOrFail({id: chosen.body.accounts[0].id})).toMatchObject({
			providerAccountId: 'file-bank:Example Card Bank:EUR',
			iban: null,
		});
		expect(await importTables().transactions.countBy({bankAccountId: currentAccount.id})).toBe(6);
		expect((await importFile(agent, cardRows)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 6,
			accounts: [{id: chosen.body.accounts[0].id}],
		});
		expect(await importTables().bankAccounts.countBy({bankConnection: {accountId: ownerId}})).toBe(2);
	});

	it('removes a saved layout without touching what it imported', async () => {
		const {agent} = await createOwner();
		const saved = await saveLayout(agent, HEADERLESS_CSV, ANSWER.headerless, {bankName: 'Example Bank'});
		const imported = await importFiles(agent, [HEADERLESS_CSV])
			.field('accountChoices', JSON.stringify({'Example Bank:EUR': 'new'}))
			.expect(201);

		await agent.delete(`/bank-imports/layouts/${saved.id}`).set('Origin', ORIGIN).expect(204);

		await agent.get('/bank-imports/layouts').expect(200, []);
		expect(await importTables().transactions.countBy({importId: imported.body.id})).toBe(4);
		expect((await importFiles(agent, [HEADERLESS_CSV]).expect(422)).body).toMatchObject({code: 'layout_unknown'});
	});

	it('reads a workbook with the layout its owner confirmed', async () => {
		const {agent} = await createOwner();
		await saveLayout(agent, WORKBOOK, ANSWER.workbook, {bankName: 'Example Workbook Bank', currency: 'EUR'});

		expect((await importFile(agent, WORKBOOK)).body).toMatchObject({
			format: 'csv',
			rowsAdded: 2,
			dateFrom: '2026-03-02',
			dateTo: '2026-03-03',
			accounts: [{name: 'Example Workbook Bank EUR', created: true}],
		});
	});

	it('sends the table of a web page to the column mapper, then imports every row with the layout its owner confirmed, once', async () => {
		const {id: ownerId, agent} = await createOwner();
		expect((await importFiles(agent, [WEB_PAGE_TABLE]).expect(422)).body).toMatchObject({code: 'layout_unknown'});
		const {id: layoutId} = await saveLayout(agent, WEB_PAGE_TABLE, ANSWER.webPageTable, {
			bankName: 'Openbank',
			currency: 'EUR',
		});
		const asWritten = {
			balances: [2219.34],
			rows: [
				['2026-11-02', '2026-11-01', 'Nómina Empresa Ejemplo', 2000, 3500],
				['2026-11-05', '2026-11-05', 'Alquiler Piso Ejemplo', -1234.56, 2265.44],
				['2026-11-05', '2026-11-05', 'Compra en Cafetería Ejemplo', -4.5, 2256.44],
				['2026-11-05', '2026-11-05', 'Compra en Cafetería Ejemplo', -4.5, 2260.94],
				['2026-11-09', '2026-11-10', 'Recibo Compañía Ejemplo & Hijos', -62.1, 2194.34],
				['2026-11-12', '2026-11-12', 'Devolución Tienda Ejemplo', 25, 2219.34],
			],
		};

		expect((await importFile(agent, WEB_PAGE_TABLE)).body).toMatchObject({rowsParsed: 6, rowsAdded: 6});
		expect(await stored(ownerId)).toEqual(asWritten);
		expect((await importFile(agent, WEB_PAGE_TABLE)).body).toMatchObject({rowsAdded: 0, rowsAlreadyPresent: 6});
		expect(await stored(ownerId)).toEqual(asWritten);
		expect((await layoutTables().layouts.findOneByOrFail({id: layoutId})).layout).toMatchObject({source: 'xlsx'});
	});

	it.each([
		{
			name: "CaixaBank's short export",
			file: OLD_EXCEL.caixabankShort,
			answer: ANSWER.caixabankShort,
			balances: [2219.41],
			rows: [
				['2026-11-02', '2026-11-01', 'Nómina Empresa Ejemplo', 2000, 3500],
				['2026-11-05', '2026-11-05', 'Compra en Cafetería Ejemplo', -4.5, 3428.9],
				['2026-11-05', '2026-11-05', 'Compra en Cafetería Ejemplo', -4.5, 3433.4],
				['2026-11-05', '2026-11-05', 'Recibo Compañía Ejemplo & Hijos Factura de octubre', -62.1, 3437.9],
				['2026-11-09', '2026-11-10', 'Alquiler Piso Ejemplo Noviembre', -1234.56, 2194.34],
				['2026-11-12', '2026-11-12', 'Devolución Tienda Ejemplo', 25.07, 2219.41],
			],
		},
		{
			name: "CaixaBank's detailed export",
			file: OLD_EXCEL.caixabankDetailed,
			answer: ANSWER.caixabankDetailed,
			balances: [1219.41],
			rows: [
				['2026-11-02', '2026-11-01', 'NÓMINA Empresa Ejemplo', 2000, 2500],
				['2026-11-05', '2026-11-05', 'COMPRA TARJETA Cafetería Ejemplo', -4.5, 2428.9],
				['2026-11-05', '2026-11-05', 'COMPRA TARJETA Cafetería Ejemplo', -4.5, 2433.4],
				['2026-11-05', '2026-11-05', 'RECIBO Compañía Ejemplo & Hijos Factura de octubre', -62.1, 2437.9],
				['2026-11-09', '2026-11-10', 'TRANSFERENCIA Alquiler Piso Ejemplo', -1234.56, 1194.34],
				['2026-11-12', '2026-11-12', 'DEVOLUCIÓN Tienda Ejemplo', 25.07, 1219.41],
			],
		},
		{
			name: "Sabadell's export",
			file: OLD_EXCEL.sabadell,
			answer: ANSWER.sabadell,
			balances: [12345719.41],
			rows: [
				['2026-11-02', '2026-11-01', 'NÓMINA EMPRESA EJEMPLO', 2000, 12347000],
				['2026-11-05', '2026-11-05', 'COMPRA CAFETERÍA EJEMPLO', -4.5, 12346928.9],
				['2026-11-05', '2026-11-05', 'COMPRA CAFETERÍA EJEMPLO', -4.5, 12346933.4],
				['2026-11-05', '2026-11-05', 'RECIBO COMPAÑÍA EJEMPLO', -62.1, 12346937.9],
				['2026-11-09', '2026-11-10', 'ALQUILER PISO EJEMPLO', -1234.56, 12345694.34],
				['2026-11-12', '2026-11-12', 'DEVOLUCIÓN TIENDA EJEMPLO', 25.07, 12345719.41],
			],
		},
		{
			name: "Bankinter's card export, with the layout saved from an .xlsx of the same columns",
			file: OLD_EXCEL.bankinterCard,
			layoutFile: createWorkbook(CARD_ROWS),
			answer: ANSWER.bankinterCard,
			balances: [null],
			rows: [
				['2026-11-02', null, 'TIENDA EJEMPLO', -27.45, null],
				['2026-11-05', null, 'CAFETERÍA EJEMPLO', -4.5, null],
				['2026-11-05', null, 'CAFETERÍA EJEMPLO', -4.5, null],
				['2026-11-09', null, 'LIBRERÍA EJEMPLO', -61.57, null],
				['2026-11-12', null, 'DEVOLUCIÓN TIENDA EJEMPLO', 10.01, null],
			],
		},
		{
			name: "Bankinter's card export with a list of pending payments, with the layout saved from one without",
			file: createOldExcel([
				...CARD_ROWS,
				['MOVIMIENTOS PENDIENTES'],
				['FECHA', 'COMERCIO/CAJERO', 'IMPORTE'],
				[46297, 'KIOSCO EJEMPLO', -3],
				['Total Movimientos Espera', null, -3],
			]),
			layoutFile: createWorkbook(CARD_ROWS),
			answer: ANSWER.bankinterCard,
			balances: [null],
			rows: [
				['2026-09-30', null, 'PANADERÍA EJEMPLO', -2.5, null],
				['2026-10-01', null, 'FARMACIA EJEMPLO', -5, null],
			],
		},
	])(
		'imports every row of an old Excel file as written, once, with a layout its owner confirmed: $name',
		async ({file, layoutFile = file, answer, balances, rows}) => {
			const {id: ownerId, agent} = await createOwner();
			await saveLayout(agent, layoutFile, answer, {
				bankName: 'Example Old Excel Bank',
				...(answer.currency === null ? {currency: 'EUR'} : {}),
			});

			expect((await importFile(agent, file)).body).toMatchObject({
				rowsParsed: rows.length,
				rowsAdded: rows.length,
				rowsDoubtful: 0,
			});
			expect(await stored(ownerId)).toEqual({balances, rows});
			expect((await importFile(agent, file)).body).toMatchObject({
				rowsAdded: 0,
				rowsAlreadyPresent: rows.length,
				rowsDoubtful: 0,
			});
			expect(await stored(ownerId)).toEqual({balances, rows});
		},
	);

	it('stores text amounts and balances with a typographic minus as money out once, however often the workbook is uploaded', async () => {
		const {id: ownerId, agent} = await createOwner();
		await saveLayout(agent, TYPOGRAPHIC_MINUS_WORKBOOK, ANSWER.typographicMinus, {bankName: 'Example Minus Bank'});

		const imported = await importFile(agent, TYPOGRAPHIC_MINUS_WORKBOOK);

		expect(imported.body).toMatchObject({rowsParsed: 4, rowsAdded: 4, rowsDoubtful: 0});
		const stored = async () =>
			(await ownerRows(ownerId))
				.map(({bookingDate, amount, creditDebitIndicator, balanceAfterAmount}) =>
					[bookingDate, amount, creditDebitIndicator, balanceAfterAmount].join(' '),
				)
				.sort();
		const rows = [
			'2026-03-02 -42.50000000 DBIT 57.50000000',
			'2026-03-03 -1120.00000000 DBIT -1062.50000000',
			'2026-03-04 2000.00000000 CRDT 937.50000000',
			'2026-03-05 -3.20000000 DBIT 934.30000000',
		];
		expect(await stored()).toEqual(rows);
		expect(await importTables().bankAccounts.findOneByOrFail({id: imported.body.accounts[0].id})).toMatchObject({
			iban: 'ES9121000418450200051332',
			currency: 'EUR',
			currentBalanceAmount: '934.30000000',
		});

		expect((await importFile(agent, TYPOGRAPHIC_MINUS_WORKBOOK)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 4,
			rowsDoubtful: 0,
		});
		expect(await stored()).toEqual(rows);
	});

	it('reads a file without a header that names its account with the layout its owner confirmed, unasked', async () => {
		const {agent} = await createOwner();
		const withAccount = Buffer.from(
			[
				'2026-03-02;-12.50;EUR;NL91ABNA0417164300;Example Shop',
				'2026-03-03;-4.20;EUR;NL91ABNA0417164300;Example Cafe',
				'',
			].join('\n'),
		);
		await saveLayout(
			agent,
			withAccount,
			{...ANSWER.headerless, account: {column: 3}, description: [4]},
			{bankName: 'Example Account Bank'},
		);

		expect((await importFile(agent, withAccount)).body).toMatchObject({
			rowsAdded: 2,
			accounts: [{name: 'NL91 ABNA 0417 1643 00', created: true}],
		});
	});

	const HEADERLESS_QUESTION = {
		bank: 'Example Bank',
		currency: 'EUR',
		layoutPreview: {
			rowCount: 4,
			dateFrom: '2026-03-02',
			dateTo: '2026-03-05',
			firstRows: [
				expect.objectContaining({
					date: '2026-03-02',
					amount: '-12.50',
					currency: 'EUR',
					description: 'Example Shop',
				}),
				expect.objectContaining({date: '2026-03-03', amount: '-850.00'}),
			],
			lastRows: [],
			totals: [{currency: 'EUR', moneyIn: '2500.00', moneyOut: '902.49'}],
			accounts: [],
		},
	};

	it('asks which account a file without a header or account goes to, with its rows as read and every account in its currency, and imports it where the owner chooses', async () => {
		const {id: ownerId, agent} = await createOwner();
		await saveLayout(agent, HEADERLESS_CSV, ANSWER.headerless, {bankName: 'Example Bank'});
		const {bankAccounts: atExampleBank} = await storeBankData(agent, {
			bankName: 'Example Bank',
			accounts: ['Example travel', 'Example savings', 'Example joint', 'Example everyday'].map((name) => ({
				name,
				isActive: false,
			})),
		});
		const atAnotherBank = await addBankAccount(agent, {}, {bankName: 'Another Bank'});
		const bankless = await importAccountWithoutBank(agent);

		const april = Buffer.from(
			[
				'2026-03-05;-39.99;EUR;Example Shop',
				'2026-04-01;-7.00;EUR;Example Bakery',
				'2026-04-02;-8.00;EUR;Example Bakery',
				'2026-04-03;-9.00;EUR;Example Bakery',
				'',
			].join('\n'),
		);
		const both = () =>
			importFiles(agent, [
				createZip([
					{name: 'march.csv', content: HEADERLESS_CSV},
					{name: 'april.csv', content: april},
				]),
			]);

		const asked = await both().expect(409);
		expect(asked.body).toMatchObject({
			code: 'target_account_unconfirmed',
			accountQuestions: [
				{
					...HEADERLESS_QUESTION,
					layoutPreview: {
						...HEADERLESS_QUESTION.layoutPreview,
						rowCount: 8,
						dateTo: '2026-04-03',
						firstRows: [
							...HEADERLESS_QUESTION.layoutPreview.firstRows,
							expect.objectContaining({date: '2026-03-05', amount: '-39.99'}),
							expect.objectContaining({
								date: '2026-04-01',
								amount: '-7.00',
								description: 'Example Bakery',
							}),
						],
						totals: [{currency: 'EUR', moneyIn: '2500.00', moneyOut: '966.48'}],
					},
					newAccount: true,
				},
			],
		});
		expect(
			(asked.body.accountQuestions[0].candidates as {bankAccountId: string}[]).map(
				({bankAccountId}) => bankAccountId,
			),
		).toEqual([...atExampleBank.reverse(), bankless, atAnotherBank].map(({id}) => id));
		expect(await ownerRows(ownerId)).toHaveLength(1);

		await both()
			.field('accountChoices', JSON.stringify({'Example Bank:EUR': bankless.id}))
			.expect(201);

		expect(await importTables().transactions.countBy({bankAccountId: bankless.id})).toBe(1 + 7);
		expect(await importTables().bankAccounts.findOneByOrFail({id: bankless.id})).toMatchObject({
			bankIdentity: null,
		});
	});

	it("records the layout's bank on the chosen account when a file with a header of that bank comes in the same drop", async () => {
		const {agent} = await createOwner();
		await saveLayout(agent, HEADERLESS_CSV, ANSWER.headerless, {bankName: 'Example Bank'});
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);
		await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'EUR'}).expect(201);
		const bankless = await importAccountWithoutBank(agent);

		await importFiles(agent, [HEADERLESS_CSV, BALANCE_CSV])
			.field('accountChoices', JSON.stringify({'Example Bank:EUR': bankless.id}))
			.expect(201);

		expect(await importTables().transactions.countBy({bankAccountId: bankless.id})).toBe(1 + 8);
		expect(await importTables().bankAccounts.findOneByOrFail({id: bankless.id})).toMatchObject({
			bankIdentity: 'name:example bank',
		});
	});

	it("asks on every drop of a file without a header or account, a new account for it recording the layout's bank", async () => {
		const {agent} = await createOwner();
		await saveLayout(agent, HEADERLESS_CSV, ANSWER.headerless, {bankName: 'Example Bank'});
		await importFiles(agent, [HEADERLESS_CSV]).expect(409);

		const imported = await importFiles(agent, [HEADERLESS_CSV])
			.field('accountChoices', JSON.stringify({'Example Bank:EUR': 'new'}))
			.expect(201);

		expect(imported.body).toMatchObject({rowsAdded: 4, accounts: [{name: 'Example Bank EUR', created: true}]});
		const [account] = imported.body.accounts as {id: string}[];
		expect(await importTables().bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'name:example bank',
		});
		expect((await importFiles(agent, [HEADERLESS_CSV]).expect(409)).body).toMatchObject({
			code: 'target_account_unconfirmed',
			accountQuestions: [{...HEADERLESS_QUESTION, candidates: [{bankAccountId: account.id}], newAccount: false}],
		});
	});

	it('routes a file that names no account by the bank its owner named and the currency they chose, also one the ECB has stopped publishing, as Revolut files go', async () => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);

		expect(proposed.body).toMatchObject({
			bankName: null,
			currencyNeeded: true,
			defaultCurrency: 'EUR',
			dateCheck: {written: '02/03/2026', date: '2026-03-02'},
			preview: {accounts: [], totals: [{currency: 'EUR', moneyIn: '1800.00', moneyOut: '677.60'}]},
		});
		await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'HRK'}).expect(201);

		const {
			bankAccounts: [first, second],
		} = await storeBankData(agent, {bankName: 'Example Bank', accounts: [{currency: 'HRK'}, {currency: 'HRK'}]});
		const refused = await importFiles(agent, [BALANCE_CSV]).expect(409);
		expect(refused.body).toMatchObject({
			code: 'ambiguous_target_account',
			accountQuestions: [
				{
					bank: 'Example Bank',
					currency: 'HRK',
					candidates: [{bankAccountId: first.id}, {bankAccountId: second.id}].sort((left, right) =>
						left.bankAccountId.localeCompare(right.bankAccountId),
					),
				},
			],
		});

		const imported = await importFiles(agent, [BALANCE_CSV])
			.field('accountChoices', JSON.stringify({'Example Bank:HRK': 'new'}))
			.expect(201);
		expect(imported.body).toMatchObject({rowsAdded: 4, accounts: [{name: 'Example Bank HRK', created: true}]});
		expect(await importTables().bankAccounts.findOneByOrFail({id: imported.body.accounts[0].id})).toMatchObject({
			providerAccountId: 'file-bank:Example Bank:HRK',
			iban: null,
			currency: 'HRK',
		});
	});
});
