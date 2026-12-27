import {type BankImportLayoutErrorCode, type BankImportLayoutProposal} from '@wisp/contracts';

import {enableFileImportMapperE2e} from '../../setup/e2e.setup';
import {invalidRequest} from '../../utils/auth-utils';
import {importTables} from '../../utils/bank-import-data';
import {importFile} from '../../utils/import-utils';
import {ANSWER, CARD_CSV, HEADERLESS_CSV, SETTLEMENT_CSV} from '../../utils/layout-answers';
import {
	CARD_MAPPING,
	confirm,
	correct,
	layoutRefusal,
	layoutTables,
	mapLayout,
	propose,
} from '../../utils/layout-proposal-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';

enableFileImportMapperE2e();

const NO_DATE = {readAs: {}, isDayCount: false};

describe('Bank import column corrections', () => {
	jest.setTimeout(60_000);

	it('reads a proposal again with the columns and amount sign its owner corrects, without a model call, and saves the corrected layout, whose import keeps purchases as money out', async () => {
		const {id: ownerId, agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.card);
		const proposed = (await propose(agent, CARD_CSV).expect(201)).body as BankImportLayoutProposal;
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
			version: expect.any(String),
			dateExample: {
				written: '02/03/2026',
				date: '2026-03-02',
				readAs: {'DD/MM/YYYY': '2026-03-02', 'MM/DD/YYYY': '2026-02-03'},
				isDayCount: false,
			},
			dateCheck: {written: '02/03/2026', date: '2026-03-02'},
			endCheck: null,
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
		expect(await layoutTables().proposals.countBy({accountId: ownerId})).toBe(1);

		const other = await createOwner();
		await correct(other.agent, proposed.id, CARD_CSV, CARD_MAPPING).expect(
			404,
			layoutRefusal(404, 'preview_not_found'),
		);

		await confirm(agent, proposed.id, {bankName: 'Example Card', currency: 'EUR'}).expect(201);
		const imported = await importFile(agent, CARD_CSV);
		expect(imported.body).toMatchObject({rowsAdded: 3});
		const stored = await importTables().transactions.find({
			where: {importId: imported.body.id},
			order: {bookingDate: 'ASC'},
		});
		expect(stored.map(({amount, counterpartyName}) => [amount, counterpartyName])).toEqual([
			['-12.50000000', 'Example Shop'],
			['-4.20000000', 'Example Cafe'],
			['20.00000000', 'Example Bank'],
		]);
	});

	it('reads a column that holds both the name and the description, as its owner chose it', async () => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.card);
		const proposed = (await propose(agent, CARD_CSV).expect(201)).body as BankImportLayoutProposal;

		const corrected = await correct(agent, proposed.id, CARD_CSV, {
			...CARD_MAPPING,
			columns: [
				{field: 'date', column: 1},
				{field: 'amount', column: 4},
				{field: 'counterparty', column: 2},
				{field: 'description', column: 2},
			],
		}).expect(200);

		expect(corrected.body.preview.firstRows[0]).toMatchObject({
			counterparty: 'Example Shop',
			description: 'Example Shop',
		});
	});

	it('saves only the reading its owner checked: a confirmation that names an earlier one is refused and saves nothing', async () => {
		const {id: ownerId, agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.card);
		const proposed = (await propose(agent, CARD_CSV).expect(201)).body as BankImportLayoutProposal;
		const corrected = (await correct(agent, proposed.id, CARD_CSV, CARD_MAPPING).expect(200))
			.body as BankImportLayoutProposal;
		const answer = {bankName: 'Example Card', currency: 'EUR'};

		await confirm(agent, proposed.id, {...answer, version: proposed.version}).expect(
			409,
			layoutRefusal(409, 'preview_changed'),
		);
		expect(await layoutTables().layouts.countBy({accountId: ownerId})).toBe(0);

		await confirm(agent, proposed.id, {...answer, version: corrected.version}).expect(201);
		expect(await layoutTables().layouts.countBy({accountId: ownerId})).toBe(1);
	});

	const columns = (...entries: Array<[field: string, column: number, onlyFor?: string]>) => ({
		...CARD_MAPPING,
		columns: entries.map(([field, column, onlyFor]) => ({field, column, onlyFor})),
	});
	const refusal = (code: BankImportLayoutErrorCode, message: string) => ({statusCode: 400, code, message});
	const malformed = (field: string, rule: unknown = expect.any(String)) => invalidRequest(`mapping${field}`, rule);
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
		const proposed = (await propose(agent, CARD_CSV).expect(201)).body as BankImportLayoutProposal;
		const before = await layoutTables().proposals.findOneByOrFail({id: proposed.id});

		const refused = await correct(agent, proposed.id, CARD_CSV, mapping).expect(400);

		expect(refused.body).toMatchObject(body);
		expect(await layoutTables().proposals.findOneByOrFail({id: proposed.id})).toEqual(before);
	});

	it.each([
		{
			problem: 'with another file',
			file: CARD_CSV,
			body: refusal('other_file', 'Choose the file these columns were worked out for.'),
		},
		{problem: 'without a file', file: null, body: invalidRequest('files', 'Send exactly one file.')},
	])('refuses a correction $problem and keeps the proposal as it was', async ({file, body}) => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.settlement);
		const proposed = (await propose(agent, SETTLEMENT_CSV).expect(201)).body as BankImportLayoutProposal;
		const before = await layoutTables().proposals.findOneByOrFail({id: proposed.id});
		const request = agent
			.post(`/bank-imports/layout-proposals/${proposed.id}/correct`)
			.set('Origin', ORIGIN)
			.field('mapping', JSON.stringify(proposed.mapping));
		if (file) request.attach('files', file, 'upload-0.bin');

		const refused = await request.expect(400);

		expect(refused.body).toEqual(body);
		expect(await layoutTables().proposals.findOneByOrFail({id: proposed.id})).toEqual(before);
	});

	it('reads the same rows with the mapping unchanged, reads dates another way, and clears and sets an optional column', async () => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.settlement);
		const settled = (await propose(agent, SETTLEMENT_CSV).expect(201)).body as BankImportLayoutProposal;
		expect(settled.mapping.columns).toEqual([
			{field: 'date', column: 1, header: 'Purchased'},
			{field: 'settlementDate', column: 2, header: 'Settled'},
			{field: 'amount', column: 4, header: 'Amount'},
			{field: 'counterparty', column: 3, header: 'Merchant'},
		]);
		const {bankName: _bankName, banks: _banks, fileColumns, ...asProposed} = settled;
		expect(fileColumns).toEqual([
			{
				column: 1,
				header: 'Purchased',
				example: '02/10/2026',
				readAs: {'DD/MM/YYYY': '2026-10-02', 'MM/DD/YYYY': '2026-02-10'},
				isDayCount: false,
			},
			{column: 2, header: 'Settled', example: '10-03', ...NO_DATE},
			{column: 3, header: 'Merchant', example: 'Example Shop', ...NO_DATE},
			{column: 4, header: 'Amount', example: '-12.50', ...NO_DATE},
		]);
		const unchanged = await correct(agent, settled.id, SETTLEMENT_CSV, settled.mapping).expect(200);
		expect(unchanged.body).toEqual(asProposed);
		const otherDates = await correct(agent, settled.id, SETTLEMENT_CSV, {
			...settled.mapping,
			dateFormat: 'MM/DD/YYYY',
		}).expect(200);
		expect((otherDates.body as BankImportLayoutProposal).dateExample).toMatchObject({
			written: '02/10/2026',
			date: '2026-02-10',
		});
		const withoutSettlement = settled.mapping.columns.filter(({field}) => field !== 'settlementDate');
		const cleared = await correct(agent, settled.id, SETTLEMENT_CSV, {
			...settled.mapping,
			columns: withoutSettlement,
		}).expect(200);
		expect((cleared.body as BankImportLayoutProposal).mapping.columns).toEqual(withoutSettlement);
		const setAgain = await correct(agent, settled.id, SETTLEMENT_CSV, settled.mapping).expect(200);
		expect((setAgain.body as BankImportLayoutProposal).mapping.columns).toEqual(settled.mapping.columns);
		expect(mapLayout).toHaveBeenCalledTimes(1);
	});

	it('lists the columns of a file without a header by number and example, and reads the same rows with the mapping unchanged', async () => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.headerless);

		const proposed = (await propose(agent, HEADERLESS_CSV).expect(201)).body as BankImportLayoutProposal;

		const {bankName: _bankName, banks: _banks, fileColumns, ...asProposed} = proposed;
		expect(fileColumns).toEqual([
			{column: 1, header: null, example: '2026-03-02', readAs: {'YYYY-MM-DD': '2026-03-02'}, isDayCount: false},
			{column: 2, header: null, example: '-12.50', ...NO_DATE},
			{column: 3, header: null, example: 'EUR', ...NO_DATE},
			{column: 4, header: null, example: 'Example Shop', ...NO_DATE},
		]);
		expect(proposed.dateExample).toMatchObject({written: '2026-03-02', date: '2026-03-02'});
		const unchanged = await correct(agent, proposed.id, HEADERLESS_CSV, proposed.mapping).expect(200);
		expect(unchanged.body).toEqual(asProposed);
	});
});
