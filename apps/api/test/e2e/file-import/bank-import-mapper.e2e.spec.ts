import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {
	type BankImportLayoutErrorCode,
	INVALID_REQUEST_MESSAGE,
	type BankImportLayoutProposal as ProposalResponse,
	bankImportLayoutErrorMessage,
} from '@wisp/contracts';
import {readFileSync} from 'node:fs';
import {Server} from 'node:net';
import {join} from 'node:path';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {namedBank} from '@modules/banking/bank-identity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankImportLayoutMiss} from '@modules/file-import/bank-import-layout-miss.entity';
import {BankImportLayoutProposal} from '@modules/file-import/bank-import-layout-proposal.entity';
import {BankImportLayout} from '@modules/file-import/bank-import-layout.entity';
import {LayoutMapper, LayoutMapperError} from '@modules/file-import/mapper/layout-mapper';
import {LayoutAnswer} from '@modules/file-import/mapper/layout-mapper.contract';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {createWorkbook, createZip} from '../../fixtures/statement-file.fixture';
import {enableFileImportMapperE2e, getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount, expectInvalidField} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {ORIGIN} from '../../utils/origin';

const layoutRefusal = (
	statusCode: number,
	code: BankImportLayoutErrorCode,
	details: {column?: number; bank?: string} = {},
) => ({
	statusCode,
	code,
	message: bankImportLayoutErrorMessage({code, ...details}),
	...details,
});

enableFileImportMapperE2e();
const mapLayout = jest.spyOn(LayoutMapper.prototype, 'mapLayout');

const FIXTURES = join(__dirname, '../../fixtures/file-import');
const DEBIT_CREDIT_CSV = readFileSync(join(FIXTURES, 'debit-credit-synthetic.csv'));
const BALANCE_CSV = readFileSync(join(FIXTURES, 'balance-synthetic.csv'));
const HEADERLESS_CSV = readFileSync(join(FIXTURES, 'headerless-synthetic.csv'));
const WORKBOOK = createWorkbook([
	['Example statement'],
	['Date', 'Details', 'Amount'],
	[46083, 'Example Shop', -12.5],
	[46084, 'Example Employer', 2500],
]);
const CARD_CSV = Buffer.from(
	[
		'Date,Merchant,Details,Amount',
		'02/03/2026,Example Shop,Card purchase,12.50',
		'03/03/2026,Example Cafe,Card purchase,4.20',
		'05/03/2026,Example Bank,Repayment,-20.00',
		'',
	].join('\n'),
);
const SETTLEMENT_CSV = Buffer.from(
	[
		'Purchased,Settled,Merchant,Amount',
		'02/10/2026,10-03,Example Shop,-12.50',
		'04/10/2026,10-06,Example Cafe,-4.20',
		'',
	].join('\n'),
);
const DEBIT_CREDIT_CONTENT = ['Example', 'Beispiel', 'Miete', 'Gehalt', '2026', '12,50', '2.500', 'DE89', '3704'];

function accountNamesFile(names: readonly string[]): Buffer {
	const rows = [
		['01/11/2026', 'Example Employer', 'salary', '0.00', '2500.00'],
		['02/11/2026', 'Transfer : Credit Card', 'card payment', '150.00', '0.00'],
		['02/11/2026', 'Transfer : Checking', 'card payment', '0.00', '150.00'],
		['03/11/2026', 'Example Shop', '', '42.10', '0.00'],
	];
	return Buffer.from(
		[
			'"Account","Date","Payee","Memo","Outflow","Inflow"',
			...rows.map((row, index) => [names[index % names.length], ...row].map((cell) => `"${cell}"`).join(',')),
			'',
		].join('\n'),
	);
}

const ANSWER: Record<
	'debitCredit' | 'balance' | 'headerless' | 'workbook' | 'accountNames' | 'card' | 'settlement',
	LayoutAnswer
> = {
	settlement: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 1,
		valueDate: null,
		transactionDate: 0,
		pending: null,
		amount: {kind: 'signed', column: 3},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: null,
		balance: null,
		counterpartyName: 2,
		counterpartyAccount: null,
		description: [],
		account: null,
	},
	card: {
		bankName: 'Example Card',
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 0,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 3},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: null,
		balance: null,
		counterpartyName: 2,
		counterpartyAccount: null,
		description: [1],
		account: null,
	},
	accountNames: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 1,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'debitCredit', moneyOutColumn: 4, moneyInColumn: 5},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: null,
		balance: null,
		counterpartyName: 2,
		counterpartyAccount: null,
		description: [3],
		account: {column: 0},
	},
	debitCredit: {
		bankName: 'Example Bank',
		dateFormat: 'DD.MM.YYYY',
		bookingDate: 0,
		valueDate: 1,
		transactionDate: null,
		pending: null,
		amount: {kind: 'debitCredit', moneyOutColumn: 4, moneyInColumn: 5},
		decimalMark: ',',
		thousandsSeparator: '.',
		currency: {column: 6},
		balance: null,
		counterpartyName: 2,
		counterpartyAccount: null,
		description: [3],
		account: {line: 1},
	},
	balance: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 0,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 3},
		decimalMark: '.',
		thousandsSeparator: ',',
		currency: null,
		balance: {column: 4, when: 'after'},
		counterpartyName: null,
		counterpartyAccount: null,
		description: [1],
		account: null,
	},
	headerless: {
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
	},
	workbook: {
		bankName: null,
		dateFormat: 'DD/MM/YYYY',
		bookingDate: 0,
		valueDate: null,
		transactionDate: null,
		pending: null,
		amount: {kind: 'signed', column: 2},
		decimalMark: '.',
		thousandsSeparator: null,
		currency: {code: 'EUR'},
		balance: null,
		counterpartyName: null,
		counterpartyAccount: null,
		description: [1],
		account: null,
	},
};

describe('Bank import column mapper', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let httpServer: Server;
	let fixtures: BankingFixtures;
	let accounts: Repository<Account>;
	let proposals: Repository<BankImportLayoutProposal>;
	let layouts: Repository<BankImportLayout>;
	let misses: Repository<BankImportLayoutMiss>;
	let bankAccounts: Repository<BankAccount>;
	let transactions: Repository<BankTransaction>;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer() as Server;
		fixtures = new BankingFixtures(app);
		accounts = app.get(getRepositoryToken(Account));
		proposals = app.get(getRepositoryToken(BankImportLayoutProposal));
		layouts = app.get(getRepositoryToken(BankImportLayout));
		misses = app.get(getRepositoryToken(BankImportLayoutMiss));
		bankAccounts = fixtures.bankAccounts;
		transactions = fixtures.transactions;
	});

	beforeEach(() => mapLayout.mockReset());

	async function createOwner(): Promise<{owner: Account; agent: TestAgent}> {
		const fresh = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await accounts.update({id: fresh.id}, {baseCurrency: 'EUR'});
		return {owner: await accounts.findOneByOrFail({id: fresh.id}), agent: fresh.agent};
	}

	function drop(agent: TestAgent, file: Buffer, {bankId}: {bankId?: string} = {}) {
		const upload = agent.post('/bank-imports').set('Origin', ORIGIN);
		if (bankId !== undefined) upload.field('bankId', bankId);
		return upload.attach('files', file, 'upload-0.bin');
	}

	function propose(agent: TestAgent, file: Buffer, {bankId}: {bankId?: string} = {}) {
		const upload = agent.post('/bank-imports/layout-proposals').set('Origin', ORIGIN);
		if (bankId !== undefined) upload.field('bankId', bankId);
		return upload.attach('files', file, 'upload-0.bin');
	}

	async function missesOf(owner: Account) {
		const rows = await misses.find({where: {accountId: owner.id}, order: {createdAt: 'ASC', id: 'ASC'}});
		return rows.map(({bankId, outcome, refusalCode}) => ({bankId, outcome, refusalCode}));
	}

	function confirm(agent: TestAgent, proposalId: string, body: Record<string, unknown>) {
		return agent.post(`/bank-imports/layout-proposals/${proposalId}/confirm`).set('Origin', ORIGIN).send(body);
	}

	function correct(agent: TestAgent, proposalId: string, file: Buffer, mapping: object | string) {
		return agent
			.post(`/bank-imports/layout-proposals/${proposalId}/correct`)
			.set('Origin', ORIGIN)
			.field('mapping', typeof mapping === 'string' ? mapping : JSON.stringify(mapping))
			.attach('files', file, 'upload-0.bin');
	}

	const CARD_MAPPING = {
		columns: [
			{field: 'date', column: 1},
			{field: 'counterparty', column: 2},
			{field: 'description', column: 3},
			{field: 'amount', column: 4},
		],
		amount: 'positiveOut',
		direction: null,
		balance: null,
		accountLine: null,
		dateFormat: 'DD/MM/YYYY',
	};

	function banksFor(agent: TestAgent, proposalId: string) {
		return agent.get(`/bank-imports/layout-proposals/${proposalId}/banks`);
	}

	async function saveLayout(agent: TestAgent, file: Buffer, answer: LayoutAnswer, body: Record<string, unknown>) {
		mapLayout.mockResolvedValueOnce(answer);
		const proposal = await propose(agent, file).expect(201);
		return (await confirm(agent, (proposal.body as ProposalResponse).id, body).expect(201)).body as {id: string};
	}

	it("works out a file's columns with one call on a masked sample, saves the confirmed layout for its owner only under the picked bank and imports the same drop with it", async () => {
		const {owner, agent} = await createOwner();
		expect((await agent.get('/bank-imports').expect(200)).body).toEqual({imports: [], mapper: true});
		const picked = {bankId: 'gls-bank'};
		expect((await drop(agent, DEBIT_CREDIT_CSV, picked).expect(422)).body).toMatchObject({
			code: 'layout_unknown',
			file: 1,
		});

		mapLayout.mockResolvedValueOnce(ANSWER.debitCredit);
		const proposed = await propose(agent, DEBIT_CREDIT_CSV, picked).expect(201);

		expect(proposed.body).toEqual({
			id: expect.any(String),
			expiresAt: expect.any(String),
			bankName: 'Example Bank',
			currencyNeeded: false,
			defaultCurrency: 'EUR',
			mapping: {
				columns: [
					{field: 'date', column: 1, header: 'Buchungstag'},
					{field: 'valueDate', column: 2, header: 'Valuta'},
					{field: 'moneyOut', column: 5, header: 'Soll'},
					{field: 'moneyIn', column: 6, header: 'Haben'},
					{field: 'currency', column: 7, header: 'Währung'},
					{field: 'counterparty', column: 3, header: 'Auftraggeber/Empfänger'},
					{field: 'description', column: 4, header: 'Verwendungszweck'},
				],
				amount: 'debitCredit',
				direction: null,
				balance: null,
				accountLine: 2,
				dateFormat: 'DD.MM.YYYY',
			},
			dateCheck: null,
			preview: {
				rowCount: 4,
				dateFrom: '2026-03-02',
				dateTo: '2026-03-05',
				firstRows: [
					['2026-03-02', '-12.50', 'Example Shop GmbH', 'Kartenzahlung Example Shop'],
					['2026-03-03', '-850.00', 'Beispiel Vermietung GmbH', 'Miete Maerz'],
					['2026-03-04', '2500.00', 'Example Employer AG', 'Gehalt Maerz'],
					['2026-03-05', '-39.99', 'Example Shop GmbH', 'Kartenzahlung Example Shop'],
				].map(([date, amount, counterparty, description]) => ({
					date,
					amount,
					currency: 'EUR',
					counterparty,
					description,
					balanceAfter: null,
				})),
				lastRows: [],
				totals: [{currency: 'EUR', moneyIn: '2500.00', moneyOut: '902.49'}],
				accounts: ['DE89370400440532013000'],
			},
		});
		expect(Date.parse(proposed.body.expiresAt) - Date.now()).toBeGreaterThan(59 * 60 * 1000);
		expect(mapLayout).toHaveBeenCalledTimes(1);
		const sent = JSON.stringify(mapLayout.mock.calls[0][0]);
		expect(sent).toContain('Verwendungszweck');
		for (const value of DEBIT_CREDIT_CONTENT) expect(sent).not.toContain(value);
		const stored = await proposals.findOneByOrFail({id: proposed.body.id});
		expect(stored).toMatchObject({accountId: owner.id, status: 'proposed', failureCode: null, bankId: 'gls-bank'});
		expect(stored.headerCells).toHaveLength(7);
		expect(stored.columnShapes).toEqual([
			'99.99.9999',
			'99.99.9999',
			'Aaaaaaa Aaaa AaaA',
			expect.any(String),
			'99,99',
			'',
			'AAA',
		]);
		const kept = JSON.stringify([stored.headerCells, stored.columnShapes, stored.layout]);
		for (const value of DEBIT_CREDIT_CONTENT) expect(kept).not.toContain(value);

		await fixtures.createConnection(owner, {aspspName: 'Rabobank', aspspCountry: 'NL'});
		expect((await banksFor(agent, proposed.body.id).expect(200)).body).toEqual({banks: ['Rabobank']});
		const unasked = await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'EUR'}).expect(400);
		expect(unasked.body).toMatchObject({
			code: 'invalid_request',
			fields: [{field: 'currency', rule: 'Leave out the currency, because this file states it.'}],
		});
		const saved = await confirm(agent, proposed.body.id, {bankName: ' Example  Bank '}).expect(201);
		expect(saved.body).toEqual({id: expect.any(String), bankName: 'Example Bank', createdAt: expect.any(String)});
		expect(await proposals.findOneByOrFail({id: proposed.body.id})).toMatchObject({status: 'confirmed'});
		expect(await layouts.findOneByOrFail({id: saved.body.id})).toMatchObject({bankId: 'gls-bank'});
		expect((await confirm(agent, proposed.body.id, {bankName: 'Example Bank'}).expect(409)).body).toEqual(
			layoutRefusal(409, 'preview_closed'),
		);

		const imported = await drop(agent, DEBIT_CREDIT_CSV, picked).expect(201);
		expect(imported.body).toMatchObject({
			bankId: 'gls-bank',
			format: 'csv',
			layout: `learned-${saved.body.id}`,
			rowsParsed: 4,
			rowsAdded: 4,
			accounts: [{name: 'DE89 3704 0044 0532 0130 00', currency: 'EUR', created: true}],
		});
		expect((await agent.get('/bank-imports/layouts').expect(200)).body).toEqual([saved.body]);
		expect(await bankAccounts.findOneByOrFail({id: imported.body.accounts[0].id})).toMatchObject({
			bankIdentity: 'name:example bank',
		});
		await fixtures.createConnection(owner, {aspspName: 'Example  Savings Bank', aspspCountry: 'DE'});
		await fixtures.createConnection(owner, {aspspName: 'ing', aspspCountry: 'NL', status: 'EXPIRED'});
		for (const status of ['PENDING_AUTHORIZATION', 'CANCELLED', 'FAILED'] as const)
			await fixtures.createConnection(owner, {aspspName: `Example ${status} Bank`, aspspCountry: 'NL', status});
		await fixtures.createConnection(owner, {aspspName: `Example ${'Long '.repeat(12)}Bank`, aspspCountry: 'NL'});
		const files = await fixtures.connections.findOneByOrFail({accountId: owner.id, provider: 'file'});
		await fixtures.createBankAccounts(files, [
			{bankIdentity: 'name:knab'},
			{bankIdentity: 'name:example credit union'},
			{bankIdentity: 'bic:EXMPDEFF'},
			{bankIdentity: 'name:revolut'},
		]);
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		const next = await propose(agent, BALANCE_CSV).expect(201);
		expect((await banksFor(agent, next.body.id).expect(200)).body).toEqual({
			banks: ['Example Bank', 'example credit union', 'Example Savings Bank', 'ing', 'Knab'],
		});
		await banksFor(agent, proposed.body.id).expect(409, layoutRefusal(409, 'preview_closed'));

		const other = await createOwner();
		expect((await drop(other.agent, DEBIT_CREDIT_CSV).expect(422)).body).toMatchObject({code: 'layout_unknown'});
		await other.agent.get('/bank-imports/layouts').expect(200, []);
		await banksFor(other.agent, next.body.id).expect(404, layoutRefusal(404, 'preview_not_found'));
		await confirm(other.agent, proposed.body.id, {bankName: 'Example Bank'}).expect(
			404,
			layoutRefusal(404, 'preview_not_found'),
		);
		await other.agent
			.delete(`/bank-imports/layouts/${saved.body.id}`)
			.set('Origin', ORIGIN)
			.expect(404, layoutRefusal(404, 'layout_not_found'));
		expect(mapLayout).toHaveBeenCalledTimes(2);
		expect(await missesOf(owner)).toEqual([
			{bankId: 'gls-bank', outcome: 'refused', refusalCode: 'layout_unknown'},
			{bankId: 'gls-bank', outcome: 'mapper', refusalCode: null},
			{bankId: 'gls-bank', outcome: 'saved_layout', refusalCode: null},
		]);
		expect(await missesOf(other.owner)).toEqual([]);
	});

	it('reads a proposal again with the columns and amount sign its owner corrects, without a model call, and saves the corrected layout, whose import keeps purchases as money out', async () => {
		const {owner, agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.card);
		const proposed = (await propose(agent, CARD_CSV).expect(201)).body as ProposalResponse;
		expect(proposed.preview).toMatchObject({
			totals: [{currency: 'EUR', moneyIn: '16.70', moneyOut: '20.00'}],
			firstRows: [expect.objectContaining({amount: '12.50', counterparty: 'Card purchase'}), {}, {}],
		});

		const corrected = await correct(agent, proposed.id, CARD_CSV, CARD_MAPPING).expect(200);
		const read = {
			id: proposed.id,
			expiresAt: proposed.expiresAt,
			currencyNeeded: true,
			defaultCurrency: 'EUR',
			mapping: {
				columns: [
					{field: 'date', column: 1, header: 'Date'},
					{field: 'amount', column: 4, header: 'Amount'},
					{field: 'counterparty', column: 2, header: 'Merchant'},
					{field: 'description', column: 3, header: 'Details'},
				],
				amount: 'positiveOut',
				direction: null,
				balance: null,
				accountLine: null,
				dateFormat: 'DD/MM/YYYY',
			},
			dateCheck: {written: expect.any(String), date: expect.any(String)},
			preview: {
				rowCount: 3,
				dateFrom: '2026-03-02',
				dateTo: '2026-03-05',
				firstRows: [
					['2026-03-02', '-12.50', 'Example Shop', 'Card purchase'],
					['2026-03-03', '-4.20', 'Example Cafe', 'Card purchase'],
					['2026-03-05', '20.00', 'Example Bank', 'Repayment'],
				].map(([date, amount, counterparty, description]) => ({
					date,
					amount,
					currency: 'EUR',
					counterparty,
					description,
					balanceAfter: null,
				})),
				lastRows: [],
				totals: [{currency: 'EUR', moneyIn: '20.00', moneyOut: '16.70'}],
				accounts: [],
			},
		};
		expect(corrected.body).toEqual(read);
		expect((await correct(agent, proposed.id, CARD_CSV, CARD_MAPPING).expect(200)).body).toEqual(read);
		expect(mapLayout).toHaveBeenCalledTimes(1);
		expect(await proposals.countBy({accountId: owner.id})).toBe(1);

		const other = await createOwner();
		await correct(other.agent, proposed.id, CARD_CSV, CARD_MAPPING).expect(
			404,
			layoutRefusal(404, 'preview_not_found'),
		);

		await confirm(agent, proposed.id, {bankName: 'Example Card', currency: 'EUR'}).expect(201);
		const imported = await drop(agent, CARD_CSV).expect(201);
		expect(imported.body).toMatchObject({rowsAdded: 3});
		const stored = await transactions.find({
			where: {importId: imported.body.id},
			order: {bookingDate: 'ASC'},
		});
		expect(stored.map(({amount, counterpartyName}) => [amount, counterpartyName])).toEqual([
			['-12.50000000', 'Example Shop'],
			['-4.20000000', 'Example Cafe'],
			['20.00000000', 'Example Bank'],
		]);
	});

	const columns = (...entries: Array<[field: string, column: number, onlyFor?: string]>) => ({
		...CARD_MAPPING,
		columns: entries.map(([field, column, onlyFor]) => ({field, column, onlyFor})),
	});
	const refusal = (code: BankImportLayoutErrorCode, message: string) => ({statusCode: 400, code, message});
	const malformed = (field: string, rule: unknown = expect.any(String)) => ({
		statusCode: 400,
		code: 'invalid_request',
		message: INVALID_REQUEST_MESSAGE,
		fields: [{field: `mapping${field}`, rule}],
	});
	const UNREADABLE = refusal(
		'layout_unreadable',
		"Some dates or amounts don't read with these columns. Check the date and amount columns and how dates are written.",
	);
	const WORDS = {moneyOut: 'Out', moneyIn: 'In'};

	it.each<[string, object | string, object]>([
		[
			'uses a column twice',
			{...CARD_MAPPING, columns: [...CARD_MAPPING.columns, {field: 'description', column: 4}]},
			{...refusal('column_used_twice', 'Column 4 is chosen twice. Choose one thing for each column.'), column: 4},
		],
		[
			'names a column the file lacks',
			columns(['date', 1], ['amount', 9]),
			{...refusal('column_not_in_file', 'This file has no column 9.'), column: 9},
		],
		[
			'leaves out the date',
			columns(['counterparty', 2], ['amount', 4]),
			refusal('date_column_missing', 'Choose the column with the date.'),
		],
		[
			'leaves out the amount',
			columns(['date', 1]),
			refusal('amount_column_missing', 'Choose the column with the amount.'),
		],
		[
			'leaves out the direction',
			{...CARD_MAPPING, amount: 'direction', direction: WORDS},
			refusal(
				'direction_columns_missing',
				'Choose the amount column and the column that says whether money went out or came in.',
			),
		],
		[
			'leaves out money out and money in',
			{...CARD_MAPPING, amount: 'debitCredit'},
			refusal('money_columns_missing', 'Choose the money out and money in columns.'),
		],
		[
			"leaves out the direction's words",
			{...columns(['date', 1], ['direction', 2], ['amount', 4]), amount: 'direction'},
			{code: 'direction_words_missing'},
		],
		[
			'uses one word for both directions',
			{
				...columns(['date', 1], ['direction', 2], ['amount', 4]),
				amount: 'direction',
				direction: {moneyOut: 'Out', moneyIn: ' Out '},
			},
			malformed('.direction.moneyIn', 'Must differ from moneyOut.'),
		],
		[
			"leaves out the balance's side",
			columns(['date', 1], ['balance', 3], ['amount', 4]),
			{code: 'balance_side_missing'},
		],
		['reads dates another way than the file writes them', {...CARD_MAPPING, dateFormat: 'YYYY-MM-DD'}, UNREADABLE],
		['reads amounts from a column of text', columns(['date', 1], ['amount', 2], ['description', 3]), UNREADABLE],
		["isn't JSON", '{columns', malformed('', 'Must be JSON.')],
		['starts at column zero', columns(['date', 0], ['amount', 4]), malformed('.columns.0.column')],
		[
			'names a column past the last one a layout holds',
			columns(['date', 201], ['amount', 4]),
			malformed('.columns.0.column'),
		],
		['names an unknown date format', {...CARD_MAPPING, dateFormat: 'YYYY'}, malformed('.dateFormat')],
		[
			'splits the date by direction',
			columns(['date', 1, 'moneyIn'], ['amount', 4]),
			malformed('.columns.0.onlyFor', 'Only counterparty and counterpartyAccount can use onlyFor.'),
		],
		[
			'puts the date in two columns',
			columns(['date', 1], ['date', 2], ['amount', 4]),
			malformed('.columns.1.field', 'Only one column can hold date.'),
		],
		[
			'puts the other party in two columns without a direction',
			columns(['date', 1], ['counterparty', 2], ['counterparty', 3], ['amount', 4]),
			malformed('.columns.2.onlyFor'),
		],
		[
			'adds a money in column to one signed amount',
			columns(['date', 1], ['counterparty', 2], ['moneyIn', 3], ['amount', 4]),
			malformed('.columns.2.field', 'The positiveOut amount reads only amount.'),
		],
		[
			'names both a column and a line for the account',
			{...columns(['date', 1], ['account', 2], ['amount', 4]), accountLine: 1},
			malformed('.accountLine', 'Must be null when a column holds the account.'),
		],
	])('refuses a correction that %s and keeps the proposal as it was', async (_, mapping, body) => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.card);
		const proposed = (await propose(agent, CARD_CSV).expect(201)).body as ProposalResponse;
		const before = await proposals.findOneByOrFail({id: proposed.id});

		const refused = await correct(agent, proposed.id, CARD_CSV, mapping).expect(400);

		expect(refused.body).toMatchObject(body);
		expect(await proposals.findOneByOrFail({id: proposed.id})).toEqual(before);
	});

	it('clears and sets an optional column, and refuses a correction with another file, without one or with a column used twice', async () => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.settlement);
		const settled = (await propose(agent, SETTLEMENT_CSV).expect(201)).body as ProposalResponse;
		expect(settled.mapping.columns).toEqual([
			{field: 'date', column: 1, header: 'Purchased'},
			{field: 'settlementDate', column: 2, header: 'Settled'},
			{field: 'amount', column: 4, header: 'Amount'},
			{field: 'counterparty', column: 3, header: 'Merchant'},
		]);
		const settledBefore = await proposals.findOneByOrFail({id: settled.id});
		const otherFile = await correct(agent, settled.id, CARD_CSV, settled.mapping).expect(400);
		expect(otherFile.body).toEqual(refusal('other_file', 'Choose the file these columns were worked out for.'));
		const withoutFile = await agent
			.post(`/bank-imports/layout-proposals/${settled.id}/correct`)
			.set('Origin', ORIGIN)
			.field('mapping', JSON.stringify(CARD_MAPPING))
			.expect(400);
		expect(withoutFile.body).toEqual({
			statusCode: 400,
			code: 'invalid_request',
			message: INVALID_REQUEST_MESSAGE,
			fields: [{field: 'files', rule: 'Send exactly one file.'}],
		});
		const refused = await correct(agent, settled.id, SETTLEMENT_CSV, {
			...settled.mapping,
			columns: [...settled.mapping.columns, {field: 'description', column: 2}],
		}).expect(400);
		expect(refused.body).toEqual({
			statusCode: 400,
			code: 'column_used_twice',
			column: 2,
			message: 'Column 2 is chosen twice. Choose one thing for each column.',
		});
		expect(await proposals.findOneByOrFail({id: settled.id})).toEqual(settledBefore);
		const withoutSettlement = settled.mapping.columns.filter(({field}) => field !== 'settlementDate');
		const cleared = await correct(agent, settled.id, SETTLEMENT_CSV, {
			...settled.mapping,
			columns: withoutSettlement,
		}).expect(200);
		expect((cleared.body as ProposalResponse).mapping.columns).toEqual(withoutSettlement);
		const setAgain = await correct(agent, settled.id, SETTLEMENT_CSV, settled.mapping).expect(200);
		expect((setAgain.body as ProposalResponse).mapping.columns).toEqual(settled.mapping.columns);
		expect(mapLayout).toHaveBeenCalledTimes(1);
	});

	it.each([
		[
			'with a blank bank name',
			{bankName: ' \t '},
			{code: 'invalid_request', fields: [{field: 'bankName', rule: 'Must contain 1 to 60 characters.'}]},
		],
		[
			'under a name longer than Wisp stores',
			{bankName: '\u2708\ufe0f'.repeat(31), currency: 'EUR'},
			{code: 'invalid_request', fields: [{field: 'bankName', rule: 'Must contain 1 to 60 characters.'}]},
		],
		[
			'in a currency that does not exist',
			{bankName: 'Example Card', currency: 'ZZZ'},
			{code: 'invalid_request', fields: [{field: 'currency', rule: expect.any(String)}]},
		],
		[
			'without the currency the file lacks',
			{bankName: 'Example Card'},
			refusal('currency_needed', 'Choose the currency of this file.'),
		],
	])('refuses to confirm a layout %s', async (_, body, expected) => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.card);
		const proposed = (await propose(agent, CARD_CSV).expect(201)).body as ProposalResponse;

		const refused = await confirm(agent, proposed.id, body).expect(400);

		expect(refused.body).toMatchObject(expected);
	});

	it('discards a rejected proposal, refuses to confirm it once closed, and refuses to confirm or reject one an hour old', async () => {
		const {owner, agent} = await createOwner();
		mapLayout.mockResolvedValue(ANSWER.balance);

		const rejected = await propose(agent, BALANCE_CSV).expect(201);
		await agent.post(`/bank-imports/layout-proposals/${rejected.body.id}/reject`).set('Origin', ORIGIN).expect(204);

		expect(await proposals.findOneByOrFail({id: rejected.body.id})).toMatchObject({status: 'rejected'});
		await correct(agent, rejected.body.id, CARD_CSV, {...CARD_MAPPING, dateFormat: 'YYYY'}).expect(400);
		const closed = await confirm(agent, rejected.body.id, {bankName: 'Example Bank', currency: 'GBP'}).expect(409);
		expect(closed.body).toEqual(layoutRefusal(409, 'preview_closed'));
		const stillClosed = await correct(
			agent,
			rejected.body.id,
			BALANCE_CSV,
			(rejected.body as ProposalResponse).mapping,
		).expect(409);
		expect(stillClosed.body).toEqual(layoutRefusal(409, 'preview_closed'));
		expect((await drop(agent, BALANCE_CSV).expect(422)).body).toMatchObject({code: 'layout_unknown'});

		const expired = await propose(agent, BALANCE_CSV).expect(201);
		await proposals.update({id: expired.body.id}, {expiresAt: new Date(Date.now() - 1000)});
		const refused = await confirm(agent, expired.body.id, {bankName: 'Example Bank', currency: 'GBP'}).expect(410);

		expect(refused.body).toMatchObject({code: 'layout_proposal_expired'});
		const notCorrected = await correct(agent, expired.body.id, BALANCE_CSV, {
			...(expired.body as ProposalResponse).mapping,
		}).expect(410);
		expect(notCorrected.body).toMatchObject({code: 'layout_proposal_expired'});
		const notRejected = await agent
			.post(`/bank-imports/layout-proposals/${expired.body.id}/reject`)
			.set('Origin', ORIGIN)
			.expect(410);
		expect(notRejected.body).toMatchObject({code: 'layout_proposal_expired'});
		expect(await proposals.findOneByOrFail({id: expired.body.id})).toMatchObject({status: 'proposed'});
		expect(await layouts.countBy({accountId: owner.id})).toBe(0);
	});

	it('refuses to confirm a proposal whose columns are not worked out yet', async () => {
		const {owner, agent} = await createOwner();
		mapLayout.mockResolvedValue(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);
		await proposals.update({id: proposed.body.id}, {layout: null});

		const refused = await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'GBP'}).expect(409);

		expect(refused.body).toEqual(layoutRefusal(409, 'preview_pending'));
		expect(await layouts.countBy({accountId: owner.id})).toBe(0);
	});

	it('refuses to confirm a stored layout that the current checks reject, and saves no layout', async () => {
		const {owner, agent} = await createOwner();
		mapLayout.mockResolvedValue(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);
		const {layout} = await proposals.findOneByOrFail({id: proposed.body.id});
		await proposals.update({id: proposed.body.id}, {layout: {...layout!, delimiter: 'tab' as never}});

		const refused = await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'GBP'}).expect(409);

		expect(refused.body).toEqual(layoutRefusal(409, 'preview_unusable'));
		expect(await layouts.countBy({accountId: owner.id})).toBe(0);
	});

	it('works out the columns of at most 5 files per owner in 24 hours, whatever their outcome', async () => {
		const {owner, agent} = await createOwner();
		const day = 24 * 60 * 60 * 1000;
		const oldest = new Date(Date.now() - day + 60 * 60 * 1000);
		for (const [index, createdAt] of [oldest, ...Array.from({length: 4}, () => new Date())].entries()) {
			const saved = await proposals.save(
				proposals.create({
					accountId: owner.id,
					fileHash: String(index).repeat(64),
					status: 'failed',
					failureCode: 'layout_not_mappable',
					headerCells: null,
					columnShapes: null,
					layout: null,
					expiresAt: new Date(),
				}),
			);
			await proposals.update({id: saved.id}, {createdAt});
		}
		const old = await proposals.save(
			proposals.create({accountId: owner.id, fileHash: 'f'.repeat(64), status: 'failed', expiresAt: new Date()}),
		);
		await proposals.update({id: old.id}, {createdAt: new Date(Date.now() - 2 * day)});

		const refused = await propose(agent, BALANCE_CSV).expect(422);

		expect(refused.body).toMatchObject({
			code: 'mapper_limit_reached',
			file: 1,
			retryAt: new Date(oldest.getTime() + day).toISOString(),
		});
		expect(mapLayout).not.toHaveBeenCalled();
		const other = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		await propose(other.agent, BALANCE_CSV).expect(201);
	});

	it.each([
		{
			name: 'a malformed answer',
			answer: () => mapLayout.mockRejectedValueOnce(new LayoutMapperError('invalid')),
			status: 422,
			code: 'layout_not_mappable',
		},
		{
			name: 'a layout that does not read every row',
			answer: () => mapLayout.mockResolvedValueOnce({...ANSWER.balance, dateFormat: 'YYYY/MM/DD'}),
			status: 422,
			code: 'layout_not_mappable',
		},
		{
			name: 'an answer that is no layout',
			answer: () => mapLayout.mockResolvedValueOnce({...ANSWER.balance, bookingDate: 9}),
			status: 422,
			code: 'layout_not_mappable',
		},
		{
			name: 'a model that failed, timed out or had no credit',
			answer: () => mapLayout.mockRejectedValueOnce(new LayoutMapperError('unavailable')),
			status: 503,
			code: 'mapper_unavailable',
		},
	])('refuses $name after one call and offers nothing', async ({answer, status, code}) => {
		const {owner, agent} = await createOwner();
		answer();

		const refused = await propose(agent, BALANCE_CSV, {bankId: 'ing-nl'}).expect(status);

		expect(refused.body).toMatchObject({code, file: 1});
		expect(mapLayout).toHaveBeenCalledTimes(1);
		expect(await proposals.findBy({accountId: owner.id})).toEqual([
			expect.objectContaining({status: 'failed', failureCode: code, layout: null}),
		]);
		expect(await missesOf(owner)).toEqual([{bankId: 'ing-nl', outcome: 'mapper', refusalCode: code}]);
	});

	it('refuses a table whose account column names two accounts after one call and offers nothing', async () => {
		const {owner, agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.accountNames);

		const refused = await propose(agent, accountNamesFile(['Checking', 'Credit Card'])).expect(422);

		expect(refused.body).toMatchObject({code: 'several_accounts', file: 1});
		expect(await proposals.findBy({accountId: owner.id})).toEqual([
			expect.objectContaining({status: 'failed', failureCode: 'several_accounts', layout: null}),
		]);
		expect(await layouts.countBy({accountId: owner.id})).toBe(0);
	});

	it('imports every row of a table whose account column names one account into one account', async () => {
		const {agent} = await createOwner();
		const file = accountNamesFile(['Checking']);
		await saveLayout(agent, file, ANSWER.accountNames, {bankName: 'Example Budget', currency: 'EUR'});

		const imported = await drop(agent, file)
			.field('accountChoices', JSON.stringify({'Example Budget:EUR': 'new'}))
			.expect(201);

		expect(imported.body).toMatchObject({rowsAdded: 4, accounts: [{name: 'Example Budget EUR', created: true}]});
	});

	it.each([
		{
			name: 'lines above the table look',
			lines: [
				'Date,Amount,Account,Note',
				'2026-03-02,-12.50,NL91ABNA0417164300,Example Shop, Examplestad',
				'2026-03-03,-4.20,NL91ABNA0417164300,Example Cafe, Examplestad, Centre',
				'2026-03-04,-1.00,NL91ABNA0417164300,Example Shop',
				'2026-03-05,-2.00,NL91ABNA0417164300,Example Shop',
				'2026-03-06,-3.00,NL91ABNA0417164300,Example Shop',
			],
		},
		{
			name: 'last line, cut short, looks',
			lines: readFileSync(join(FIXTURES, 'starling-cut-last-line-synthetic.csv'), 'utf8').trimEnd().split('\n'),
		},
	])('refuses to work out the columns of a file whose $name like rows, without a call', async ({lines}) => {
		const {owner, agent} = await createOwner();
		const file = Buffer.from([...lines, ''].join('\n'));
		expect((await drop(agent, file).expect(422)).body).toMatchObject({code: 'layout_unknown', file: 1});

		const refused = await propose(agent, file).expect(422);

		expect(refused.body).toMatchObject({code: 'layout_not_mappable', file: 1});
		expect(mapLayout).not.toHaveBeenCalled();
		expect(await proposals.countBy({accountId: owner.id})).toBe(0);
	});

	it.each([
		{
			name: 'the PDF signature and text that reads as a table',
			code: 'pdf_not_supported',
			status: 415,
			file: () =>
				Buffer.from(
					[
						'%PDF-1.7',
						'Date,Amount,Description',
						'2026-03-02,-12.50,Example Shop',
						'2026-03-03,-4.20,Example Cafe',
						'%%EOF',
						'',
					].join('\n'),
				),
		},
		{
			name: 'a header wider than a layout holds',
			code: 'unsupported_format',
			status: 415,
			file: () =>
				Buffer.from(
					[
						['Date', 'Amount', ...Array.from({length: 199}, () => 'Note')].join(','),
						['2026-03-02', '-12.50', ...Array.from({length: 199}, () => 'Example')].join(','),
						['2026-03-03', '-4.20', ...Array.from({length: 199}, () => 'Example')].join(','),
						'',
					].join('\n'),
				),
		},
		{
			name: 'a header cell longer than a layout holds',
			code: 'layout_not_mappable',
			status: 422,
			file: () =>
				Buffer.from(
					[
						`Date,Amount,Note ${'n'.repeat(200)}`,
						'2026-03-02,-12.50,Example Shop',
						'2026-03-03,-4.20,Example Cafe',
						'',
					].join('\n'),
				),
		},
		{
			name: 'a header larger than a saved layout holds',
			code: 'layout_not_mappable',
			status: 422,
			file: () =>
				Buffer.from(
					[
						['Date', 'Amount', ...Array.from({length: 118}, () => 'N'.repeat(150))].join(','),
						['2026-03-02', '-12.50', ...Array.from({length: 118}, () => 'x')].join(','),
						['2026-03-03', '-4.20', ...Array.from({length: 118}, () => 'x')].join(','),
						'',
					].join('\n'),
				),
		},
		{
			name: 'a sample larger than any bank export sends',
			code: 'layout_not_mappable',
			status: 422,
			file: () =>
				Buffer.from(
					[
						['Date', 'Amount', ...Array.from({length: 148}, () => 'Note')].join(','),
						...Array.from({length: 8}, (_, row) =>
							[
								`2026-03-0${row + 1}`,
								`-${row + 1}.50`,
								...Array.from(
									{length: 148},
									(__, column) => `Example ${'x'.repeat(50)} ${row}-${column}`,
								),
							].join(','),
						),
						'',
					].join('\n'),
				),
		},
	])(
		'refuses to work out the columns of a file with $name, without a call or a used proposal',
		async ({file, code, status}) => {
			const {owner, agent} = await createOwner();

			const refused = await propose(agent, file()).expect(status);

			expect(refused.body).toMatchObject({code, file: 1});
			expect(mapLayout).not.toHaveBeenCalled();
			expect(await proposals.countBy({accountId: owner.id})).toBe(0);
		},
	);

	it("asks where a saved layout's file goes when the account its IBAN names holds none of its rows, and imports it where the owner chooses", async () => {
		const {owner, agent} = await createOwner();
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
		const imported = await drop(agent, current).expect(201);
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

		expect((await drop(agent, currentRows).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 6,
			accounts: [{id: currentAccount.id, created: false}],
		});

		const refused = await drop(agent, cardRows).expect(409);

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
		expect(await transactions.countBy({bankAccountId: currentAccount.id})).toBe(6);

		const chosen = await drop(agent, cardRows)
			.field('accountChoices', JSON.stringify({'Example Card Bank:EUR': 'new'}))
			.expect(201);

		expect(chosen.body).toMatchObject({rowsAdded: 6, accounts: [{name: 'Example Card Bank EUR', created: true}]});
		expect(await bankAccounts.findOneByOrFail({id: chosen.body.accounts[0].id})).toMatchObject({
			providerAccountId: 'file-bank:Example Card Bank:EUR',
			iban: null,
		});
		expect(await transactions.countBy({bankAccountId: currentAccount.id})).toBe(6);
		expect((await drop(agent, cardRows).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 6,
			accounts: [{id: chosen.body.accounts[0].id}],
		});
		expect(await bankAccounts.countBy({bankConnection: {accountId: owner.id}})).toBe(2);
	});

	it("checks a saved layout's rows against a synced account too, and asks only about statements of a bank and currency of their own", async () => {
		const {owner, agent} = await createOwner();
		const days = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'];
		const [first, second] = ['NL86BUNQ2000000001', 'NL05BUNQ2000000101'];
		const connection = await fixtures.createConnection(owner);
		const synced = await fixtures.createBankAccount(connection, {iban: first});
		await fixtures.createTransactions(
			synced,
			days.map((bookingDate, index) => ({bookingDate, valueDate: bookingDate, amount: `-${index + 1}0.00`})),
		);
		const card = (ibans: string[]) =>
			Buffer.from(
				[
					'Linked account,Currency,Card,Date,Amount,Description',
					...ibans.flatMap((iban) =>
						days.map((day, index) => `${iban},EUR,9999,${day},-${index + 3}.40,Example Card Shop`),
					),
					'',
				].join('\n'),
			);
		await saveLayout(
			agent,
			card([first]),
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
		const bunq = Buffer.from(
			[
				'"Date","Amount","Account","Counterparty","Name","Description"',
				`"2026-03-09","-1,00","${first}","","Example Shop","Example"`,
				'',
			].join('\n'),
		);
		expect((await drop(agent, card([first])).expect(409)).body).toMatchObject({
			code: 'target_account_unconfirmed',
			accountQuestions: [{bank: 'Example Card Bank', candidates: [{bankAccountId: synced.id, imported: false}]}],
		});
		await fixtures.createTransactions(
			await fixtures.createBankAccount(connection, {iban: second}),
			days.map((bookingDate) => ({bookingDate, valueDate: bookingDate, amount: '-99.00'})),
		);
		for (const files of [[card([first]), bunq], [card([first, second])]]) {
			const refused = drop(agent, files[0]);
			if (files[1]) refused.attach('files', files[1], 'upload-1.bin');
			expect((await refused.expect(409)).body).toEqual(
				expect.objectContaining({code: 'target_account_unconfirmed', accountQuestions: []}),
			);
		}
		expect(await transactions.countBy({bankAccountId: synced.id})).toBe(5);
	});

	it("refuses a bank name of Wisp's own files that name no account, so a layout never shares their accounts", async () => {
		const {owner, agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);

		for (const [bankName, bank] of [
			[' revolut ', 'Revolut'],
			['REVOLUT', 'Revolut'],
			['Ｒｅｖｏｌｕｔ', 'Revolut'],
			['rabobank', 'Rabobank'],
		]) {
			const refused = await confirm(agent, proposed.body.id, {bankName, currency: 'GBP'}).expect(400);
			expect(refused.body).toEqual({
				statusCode: 400,
				code: 'bank_name_reserved',
				bank,
				message: `${bank}'s own exports already import into your ${bank} accounts. Name this bank differently.`,
			});
		}
		expect(await layouts.countBy({accountId: owner.id})).toBe(0);
		await confirm(agent, proposed.body.id, {bankName: 'Revolut Example', currency: 'GBP'}).expect(201);
		mapLayout.mockResolvedValueOnce(ANSWER.debitCredit);
		const named = await propose(agent, DEBIT_CREDIT_CSV).expect(201);
		await confirm(agent, named.body.id, {bankName: 'Rabobank'}).expect(201);
	});

	it('refuses to save a layout too large to send to the file reader with the others', async () => {
		const {owner, agent} = await createOwner();
		const headings = Array.from({length: 84}, (_, index) => `Heading ${index} `.padEnd(190, 'x'));
		const filler = Array.from({length: 82}, () => 'x');
		const wide = Buffer.from(
			[
				headings.join(';'),
				['02.03.2026', '-12,50', ...filler].join(';'),
				['03.03.2026', '-4,20', ...filler].join(';'),
				'',
			].join('\n'),
		);
		mapLayout.mockResolvedValueOnce({
			...ANSWER.balance,
			dateFormat: 'DD.MM.YYYY',
			amount: {kind: 'signed', column: 1},
			decimalMark: ',',
			thousandsSeparator: null,
			currency: {code: 'EUR'},
			balance: null,
			description: [],
		});
		const proposed = await propose(agent, wide).expect(201);

		const refused = await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'EUR'}).expect(422);

		expect(refused.body).toMatchObject({code: 'layout_not_mappable'});
		expect(await layouts.countBy({accountId: owner.id})).toBe(0);
	});

	it('removes a saved layout without touching what it imported', async () => {
		const {agent} = await createOwner();
		const saved = await saveLayout(agent, HEADERLESS_CSV, ANSWER.headerless, {bankName: 'Example Bank'});
		const imported = await drop(agent, HEADERLESS_CSV)
			.field('accountChoices', JSON.stringify({'Example Bank:EUR': 'new'}))
			.expect(201);

		await agent.delete(`/bank-imports/layouts/${saved.id}`).set('Origin', ORIGIN).expect(204);

		await agent.get('/bank-imports/layouts').expect(200, []);
		expect(await transactions.countBy({importId: imported.body.id})).toBe(4);
		expect((await drop(agent, HEADERLESS_CSV).expect(422)).body).toMatchObject({code: 'layout_unknown'});
	});

	it('reads a workbook with the layout its owner confirmed', async () => {
		const {agent} = await createOwner();
		await saveLayout(agent, WORKBOOK, ANSWER.workbook, {bankName: 'Example Workbook Bank', currency: 'EUR'});

		expect((await drop(agent, WORKBOOK).expect(201)).body).toMatchObject({
			format: 'csv',
			rowsAdded: 2,
			dateFrom: '2026-03-02',
			dateTo: '2026-03-03',
			accounts: [{name: 'Example Workbook Bank EUR', created: true}],
		});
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

		expect((await drop(agent, withAccount).expect(201)).body).toMatchObject({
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
		const {owner, agent} = await createOwner();
		await saveLayout(agent, HEADERLESS_CSV, ANSWER.headerless, {bankName: 'Example Bank'});
		const exampleBank = await fixtures.createConnection(owner, {aspspName: 'Example Bank'});
		const joint = await fixtures.createBankAccount(exampleBank, {
			id: 'b0000000-0000-4000-8000-000000000001',
			name: 'Example joint',
			isActive: false,
		});
		const everyday = await fixtures.createBankAccount(exampleBank, {
			id: 'b0000000-0000-4000-8000-000000000002',
			name: 'Example everyday',
			isActive: false,
		});
		const atAnotherBank = await fixtures.createBankAccount(
			await fixtures.createConnection(owner, {aspspName: 'Another Bank'}),
		);
		const files = await fixtures.createConnection(owner, {
			provider: 'file',
			aspspName: 'Imported files',
			aspspCountry: 'ZZ',
		});
		const bankless = await fixtures.createBankAccount(files, {
			providerAccountId: 'file:EXAMPLE-ID:EUR',
			identificationHash: 'file:example-id',
			name: 'Example imported',
			bankIdentity: null,
		});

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
			drop(
				agent,
				createZip([
					{name: 'march.csv', content: HEADERLESS_CSV},
					{name: 'april.csv', content: april},
				]),
			);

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
		).toEqual([everyday, joint, bankless, atAnotherBank].map(({id}) => id));
		expect(await transactions.count({where: {bankAccount: {bankConnection: {account: {id: owner.id}}}}})).toBe(0);

		await both()
			.field('accountChoices', JSON.stringify({'Example Bank:EUR': bankless.id}))
			.expect(201);

		expect(await transactions.countBy({bankAccountId: bankless.id})).toBe(7);
		expect(await bankAccounts.findOneByOrFail({id: bankless.id})).toMatchObject({bankIdentity: null});
	});

	it("records the layout's bank on the chosen account when a file with a header of that bank comes in the same drop", async () => {
		const {owner, agent} = await createOwner();
		await saveLayout(agent, HEADERLESS_CSV, ANSWER.headerless, {bankName: 'Example Bank'});
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);
		await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'EUR'}).expect(201);
		const files = await fixtures.createConnection(owner, {
			provider: 'file',
			aspspName: 'Imported files',
			aspspCountry: 'ZZ',
		});
		const bankless = await fixtures.createBankAccount(files, {
			providerAccountId: 'file:EXAMPLE-ID:EUR',
			identificationHash: 'file:example-id',
			bankIdentity: null,
		});

		await drop(agent, HEADERLESS_CSV)
			.attach('files', BALANCE_CSV, 'upload-1.bin')
			.field('accountChoices', JSON.stringify({'Example Bank:EUR': bankless.id}))
			.expect(201);

		expect(await transactions.countBy({bankAccountId: bankless.id})).toBe(8);
		expect(await bankAccounts.findOneByOrFail({id: bankless.id})).toMatchObject({
			bankIdentity: 'name:example bank',
		});
	});

	it("asks on every drop of a file without a header or account, a new account for it recording the layout's bank", async () => {
		const {agent} = await createOwner();
		await saveLayout(agent, HEADERLESS_CSV, ANSWER.headerless, {bankName: 'Example Bank'});
		await drop(agent, HEADERLESS_CSV).expect(409);

		const imported = await drop(agent, HEADERLESS_CSV)
			.field('accountChoices', JSON.stringify({'Example Bank:EUR': 'new'}))
			.expect(201);

		expect(imported.body).toMatchObject({rowsAdded: 4, accounts: [{name: 'Example Bank EUR', created: true}]});
		const [account] = imported.body.accounts as {id: string}[];
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
			bankIdentity: 'name:example bank',
		});
		expect((await drop(agent, HEADERLESS_CSV).expect(409)).body).toMatchObject({
			code: 'target_account_unconfirmed',
			accountQuestions: [{...HEADERLESS_QUESTION, candidates: [{bankAccountId: account.id}], newAccount: false}],
		});
	});

	it('routes a file that names no account by the bank its owner named and the currency they chose, also one the ECB has stopped publishing, as Revolut files go', async () => {
		const {owner, agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);

		expect(proposed.body).toMatchObject({
			bankName: null,
			currencyNeeded: true,
			defaultCurrency: 'EUR',
			dateCheck: {written: '02/03/2026', date: '2026-03-02'},
			preview: {accounts: [], totals: [{currency: 'EUR', moneyIn: '1800.00', moneyOut: '677.60'}]},
		});
		await confirm(agent, proposed.body.id, {bankName: 'Example Bank'}).expect(
			400,
			layoutRefusal(400, 'currency_needed'),
		);
		expectInvalidField(
			await confirm(agent, proposed.body.id, {bankName: '', currency: 'HRK'}).expect(400),
			'bankName',
		);
		expectInvalidField(
			await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'hrk'}).expect(400),
			'currency',
		);
		await confirm(agent, proposed.body.id, {bankName: `Example  ${'B'.repeat(52)}`, currency: 'HRK'}).expect(400);
		await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'HRK'}).expect(201);

		const connection = await fixtures.createConnection(owner, {aspspName: 'Example Bank'});
		const first = await fixtures.createBankAccount(connection, {currency: 'HRK'});
		const second = await fixtures.createBankAccount(connection, {currency: 'HRK'});
		const refused = await drop(agent, BALANCE_CSV).expect(409);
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

		const imported = await drop(agent, BALANCE_CSV)
			.field('accountChoices', JSON.stringify({'Example Bank:HRK': 'new'}))
			.expect(201);
		expect(imported.body).toMatchObject({rowsAdded: 4, accounts: [{name: 'Example Bank HRK', created: true}]});
		expect(await bankAccounts.findOneByOrFail({id: imported.body.accounts[0].id})).toMatchObject({
			providerAccountId: 'file-bank:Example Bank:HRK',
			iban: null,
			currency: 'HRK',
		});
	});

	it("imports a file that names no account into its bank's account however an earlier layout spelled the bank", async () => {
		const {owner, agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);
		await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'EUR'}).expect(201);
		const files = await fixtures.createConnection(owner, {
			provider: 'file',
			aspspName: 'Imported files',
			aspspCountry: 'ZZ',
		});
		const earlier = await fixtures.createBankAccount(files, {
			providerAccountId: 'file-bank:example  BANK:EUR',
			currency: 'EUR',
			...namedBank('example  BANK'),
		});

		const imported = await drop(agent, BALANCE_CSV).expect(201);

		expect(imported.body).toMatchObject({rowsAdded: 4, accounts: [{id: earlier.id, created: false}]});
		expect(await bankAccounts.countBy({bankConnection: {id: files.id}})).toBe(1);
	});
});
