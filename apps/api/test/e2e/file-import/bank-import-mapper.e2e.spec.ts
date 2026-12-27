import {Logger} from '@nestjs/common';
import type {BankImportLayoutProposal} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {LayoutMapperError} from '@modules/file-import/saved-layouts/mapper/layout-mapper';

import {enableFileImportMapperE2e} from '../../setup/e2e.setup';
import {addBankAccount, importTables, missesOf} from '../../utils/bank-import-data';
import {debit, localAccountStatement} from '../../utils/bank-import-files';
import {statementFile} from '../../utils/import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {ANSWER, BALANCE_CSV, CARD_CSV, DEBIT_CREDIT_CSV, accountNamesFile} from '../../utils/layout-answers';
import {
	CARD_MAPPING,
	confirm,
	correct,
	layoutRefusal,
	layoutTables,
	mapLayout,
	propose,
	saveLayout,
} from '../../utils/layout-proposal-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner, storeBankData} from '../../utils/owner';

enableFileImportMapperE2e();

const DEBIT_CREDIT_CONTENT = ['Example', 'Beispiel', 'Miete', 'Gehalt', '2026', '12,50', '2.500', 'DE89', '3704'];

const ONE_DATE = {readAs: {'DD.MM.YYYY': '2026-03-02'}, isDayCount: false};

describe('Bank import column mapper', () => {
	jest.setTimeout(60_000);

	function banksFor(agent: TestAgent, proposalId: string) {
		return agent.get(`/bank-imports/layout-proposals/${proposalId}/banks`);
	}

	it("works out a file's columns with one call on a masked sample, saves the confirmed layout for its owner only under the picked bank and imports the same drop with it", async () => {
		const {id: ownerId, agent} = await createOwner();
		expect((await agent.get('/bank-imports').expect(200)).body).toEqual({imports: [], mapper: true});
		const logged = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((level) =>
			jest.spyOn(Logger.prototype, level),
		);
		const picked = {bankId: 'gls-bank'};
		expect((await importFiles(agent, [DEBIT_CREDIT_CSV], picked).expect(422)).body).toMatchObject({
			code: 'layout_unknown',
			file: 1,
		});

		mapLayout.mockResolvedValueOnce(ANSWER.debitCredit);
		const proposed = await propose(agent, DEBIT_CREDIT_CSV, picked).expect(201);

		expect(proposed.body).toEqual({
			id: expect.any(String),
			expiresAt: expect.any(String),
			bankName: 'Example Bank',
			banks: [],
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
			fileColumns: [
				{column: 1, header: 'Buchungstag', example: '02.03.2026', ...ONE_DATE},
				{column: 2, header: 'Valuta', example: '02.03.2026', ...ONE_DATE},
				{
					column: 3,
					header: 'Auftraggeber/Empfänger',
					example: 'Example Shop GmbH',
					readAs: {},
					isDayCount: false,
				},
				{
					column: 4,
					header: 'Verwendungszweck',
					example: 'Kartenzahlung Example Shop',
					readAs: {},
					isDayCount: false,
				},
				{column: 5, header: 'Soll', example: '12,50', readAs: {}, isDayCount: false},
				{column: 6, header: 'Haben', example: '2.500,00', readAs: {}, isDayCount: false},
				{column: 7, header: 'Währung', example: 'EUR', readAs: {}, isDayCount: false},
			],
			version: expect.any(String),
			dateExample: {written: '02.03.2026', date: '2026-03-02', ...ONE_DATE},
			dateCheck: null,
			endCheck: null,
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
		const stored = await layoutTables().proposals.findOneByOrFail({id: proposed.body.id});
		expect(stored).toMatchObject({accountId: ownerId, status: 'proposed', failureCode: null, bankId: 'gls-bank'});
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
		const storedAndLogged = JSON.stringify([stored, logged.map(({mock}) => mock.calls)]);
		expect(storedAndLogged).toContain(proposed.body.id);
		for (const value of ['02.03.2026', 'Example Shop', 'Kartenzahlung', '12,50', '2.500,00'])
			expect(storedAndLogged).not.toContain(value);
		for (const spy of logged) spy.mockRestore();

		await addBankAccount(agent, {}, {bankName: 'Rabobank', bankCountry: 'NL'});
		expect((await banksFor(agent, proposed.body.id).expect(200)).body).toEqual({banks: ['Rabobank']});
		const unasked = await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'EUR'}).expect(400);
		expect(unasked.body).toMatchObject({
			code: 'invalid_request',
			fields: [{field: 'currency', rule: 'Leave out the currency, because this file states it.'}],
		});
		const saved = await confirm(agent, proposed.body.id, {bankName: ' Example  Bank '}).expect(201);
		expect(saved.body).toEqual({id: expect.any(String), bankName: 'Example Bank', createdAt: expect.any(String)});
		expect(await layoutTables().proposals.findOneByOrFail({id: proposed.body.id})).toMatchObject({
			status: 'confirmed',
		});
		expect(await layoutTables().layouts.findOneByOrFail({id: saved.body.id})).toMatchObject({bankId: 'gls-bank'});
		expect((await confirm(agent, proposed.body.id, {bankName: 'Example Bank'}).expect(409)).body).toEqual(
			layoutRefusal(409, 'preview_closed'),
		);

		const imported = await importFiles(agent, [DEBIT_CREDIT_CSV], picked).expect(201);
		expect(imported.body).toMatchObject({
			bankId: 'gls-bank',
			format: 'csv',
			layout: `learned-${saved.body.id}`,
			rowsParsed: 4,
			rowsAdded: 4,
			accounts: [{name: 'DE89 3704 0044 0532 0130 00', currency: 'EUR', created: true}],
		});
		expect((await agent.get('/bank-imports/layouts').expect(200)).body).toEqual([saved.body]);
		expect(await importTables().bankAccounts.findOneByOrFail({id: imported.body.accounts[0].id})).toMatchObject({
			bankIdentity: 'name:example bank',
		});
		await addBankAccount(agent, {}, {bankName: 'Example  Savings Bank', bankCountry: 'DE'});
		await addBankAccount(agent, {}, {bankName: 'ing', bankCountry: 'NL', status: 'EXPIRED'});
		for (const status of ['PENDING_AUTHORIZATION', 'CANCELLED', 'FAILED'] as const)
			await addBankAccount(agent, {}, {bankName: `Example ${status} Bank`, bankCountry: 'NL', status});
		await addBankAccount(agent, {}, {bankName: `Example ${'Long '.repeat(12)}Bank`, bankCountry: 'NL'});
		await storeBankData(agent, {
			statementFiles: true,
			accounts: [{bankName: 'Knab'}, {bankName: 'example credit union'}, {bankName: 'Revolut'}],
		});
		await importFile(agent, localAccountStatement('EXMPDEFF', [debit('1.00', '2026-03-02', 'Example Shop')]));
		mapLayout.mockResolvedValueOnce(ANSWER.balance);
		const next = await propose(agent, BALANCE_CSV).expect(201);
		const banks = ['Example Bank', 'example credit union', 'Example Savings Bank', 'ing', 'Knab'];
		expect(next.body.banks).toEqual(banks);
		expect((await banksFor(agent, next.body.id).expect(200)).body).toEqual({banks});
		await banksFor(agent, proposed.body.id).expect(409, layoutRefusal(409, 'preview_closed'));

		const other = await createOwner();
		expect((await importFiles(other.agent, [DEBIT_CREDIT_CSV]).expect(422)).body).toMatchObject({
			code: 'layout_unknown',
		});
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
		expect(await missesOf(ownerId)).toEqual([
			{bankId: 'gls-bank', outcome: 'refused', refusalCode: 'layout_unknown'},
			{bankId: 'gls-bank', outcome: 'mapper', refusalCode: null},
			{bankId: 'gls-bank', outcome: 'saved_layout', refusalCode: null},
		]);
		expect(await missesOf(other.id)).toEqual([]);
	});

	it.each([
		[
			'with a blank bank name',
			{bankName: ' \t '},
			{code: 'invalid_request', fields: [{field: 'bankName', rule: 'Must contain 1 to 60 characters.'}]},
		],
		[
			'with an empty bank name',
			{bankName: '', currency: 'HRK'},
			{code: 'invalid_request', fields: [{field: 'bankName', rule: 'Must contain 1 to 60 characters.'}]},
		],
		[
			'under a name one character too long with its double space',
			{bankName: `Example  ${'B'.repeat(52)}`, currency: 'HRK'},
			{code: 'invalid_request', fields: [{field: 'bankName', rule: 'Must contain 1 to 60 characters.'}]},
		],
		[
			'under a name longer than Wisp stores',
			{bankName: '\u2708\ufe0f'.repeat(31), currency: 'EUR'},
			{code: 'invalid_request', fields: [{field: 'bankName', rule: 'Must contain 1 to 60 characters.'}]},
		],
		[
			'in a currency written in lower case',
			{bankName: 'Example Card', currency: 'hrk'},
			{code: 'invalid_request', fields: [{field: 'currency', rule: expect.any(String)}]},
		],
		[
			'in a currency that does not exist',
			{bankName: 'Example Card', currency: 'ZZZ'},
			{code: 'invalid_request', fields: [{field: 'currency', rule: expect.any(String)}]},
		],
		[
			'without the currency the file lacks',
			{bankName: 'Example Card'},
			{statusCode: 400, code: 'currency_needed', message: 'Choose the currency of this file.'},
		],
	])('refuses to confirm a layout %s', async (_, body, expected) => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.card);
		const proposed = (await propose(agent, CARD_CSV).expect(201)).body as BankImportLayoutProposal;

		const refused = await confirm(agent, proposed.id, body).expect(400);

		expect(refused.body).toMatchObject(expected);
	});

	it('discards a rejected proposal, refuses to confirm it once closed, and refuses to confirm or reject one an hour old', async () => {
		const {id: ownerId, agent} = await createOwner();
		mapLayout.mockResolvedValue(ANSWER.balance);

		const rejected = await propose(agent, BALANCE_CSV).expect(201);
		await agent.post(`/bank-imports/layout-proposals/${rejected.body.id}/reject`).set('Origin', ORIGIN).expect(204);

		expect(await layoutTables().proposals.findOneByOrFail({id: rejected.body.id})).toMatchObject({
			status: 'rejected',
		});
		await correct(agent, rejected.body.id, CARD_CSV, {...CARD_MAPPING, dateFormat: 'YYYY'}).expect(400);
		const closed = await confirm(agent, rejected.body.id, {bankName: 'Example Bank', currency: 'GBP'}).expect(409);
		expect(closed.body).toEqual(layoutRefusal(409, 'preview_closed'));
		const stillClosed = await correct(
			agent,
			rejected.body.id,
			BALANCE_CSV,
			(rejected.body as BankImportLayoutProposal).mapping,
		).expect(409);
		expect(stillClosed.body).toEqual(layoutRefusal(409, 'preview_closed'));
		expect((await importFiles(agent, [BALANCE_CSV]).expect(422)).body).toMatchObject({code: 'layout_unknown'});

		const expired = await propose(agent, BALANCE_CSV).expect(201);
		await layoutTables().proposals.update({id: expired.body.id}, {expiresAt: new Date(Date.now() - 1000)});
		const refused = await confirm(agent, expired.body.id, {bankName: 'Example Bank', currency: 'GBP'}).expect(410);

		expect(refused.body).toMatchObject({code: 'layout_proposal_expired'});
		const notCorrected = await correct(agent, expired.body.id, BALANCE_CSV, {
			...(expired.body as BankImportLayoutProposal).mapping,
		}).expect(410);
		expect(notCorrected.body).toMatchObject({code: 'layout_proposal_expired'});
		const notRejected = await agent
			.post(`/bank-imports/layout-proposals/${expired.body.id}/reject`)
			.set('Origin', ORIGIN)
			.expect(410);
		expect(notRejected.body).toMatchObject({code: 'layout_proposal_expired'});
		expect(await layoutTables().proposals.findOneByOrFail({id: expired.body.id})).toMatchObject({
			status: 'proposed',
		});
		expect(await layoutTables().layouts.countBy({accountId: ownerId})).toBe(0);
	});

	it('refuses to confirm a proposal whose columns are not worked out yet', async () => {
		const {id: ownerId, agent} = await createOwner();
		mapLayout.mockResolvedValue(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);
		await layoutTables().proposals.update({id: proposed.body.id}, {layout: null});

		const refused = await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'GBP'}).expect(409);

		expect(refused.body).toEqual(layoutRefusal(409, 'preview_pending'));
		expect(await layoutTables().layouts.countBy({accountId: ownerId})).toBe(0);
	});

	it('refuses to confirm a stored layout that the current checks reject, and saves no layout', async () => {
		const {id: ownerId, agent} = await createOwner();
		mapLayout.mockResolvedValue(ANSWER.balance);
		const proposed = await propose(agent, BALANCE_CSV).expect(201);
		const {layout} = await layoutTables().proposals.findOneByOrFail({id: proposed.body.id});
		await layoutTables().proposals.update(
			{id: proposed.body.id},
			{layout: {...layout!, delimiter: 'tab' as never}},
		);

		const refused = await confirm(agent, proposed.body.id, {bankName: 'Example Bank', currency: 'GBP'}).expect(409);

		expect(refused.body).toEqual(layoutRefusal(409, 'preview_unusable'));
		expect(await layoutTables().layouts.countBy({accountId: ownerId})).toBe(0);
	});

	it('works out the columns of at most 5 files per owner in 24 hours, whatever their outcome', async () => {
		const {id: ownerId, agent} = await createOwner();
		const day = 24 * 60 * 60 * 1000;
		const oldest = new Date(Date.now() - day + 60 * 60 * 1000);
		for (const [index, createdAt] of [oldest, ...Array.from({length: 4}, () => new Date())].entries()) {
			const saved = await layoutTables().proposals.save(
				layoutTables().proposals.create({
					accountId: ownerId,
					fileHash: String(index).repeat(64),
					status: 'failed',
					failureCode: 'layout_not_mappable',
					headerCells: null,
					columnShapes: null,
					layout: null,
					expiresAt: new Date(),
				}),
			);
			await layoutTables().proposals.update({id: saved.id}, {createdAt});
		}
		const old = await layoutTables().proposals.save(
			layoutTables().proposals.create({
				accountId: ownerId,
				fileHash: 'f'.repeat(64),
				status: 'failed',
				expiresAt: new Date(),
			}),
		);
		await layoutTables().proposals.update({id: old.id}, {createdAt: new Date(Date.now() - 2 * day)});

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
		const {id: ownerId, agent} = await createOwner();
		answer();

		const refused = await propose(agent, BALANCE_CSV, {bankId: 'ing-nl'}).expect(status);

		expect(refused.body).toMatchObject({code, file: 1});
		expect(mapLayout).toHaveBeenCalledTimes(1);
		expect(await layoutTables().proposals.findBy({accountId: ownerId})).toEqual([
			expect.objectContaining({status: 'failed', failureCode: code, layout: null}),
		]);
		expect(await missesOf(ownerId)).toEqual([{bankId: 'ing-nl', outcome: 'mapper', refusalCode: code}]);
	});

	it('refuses a table whose account column names two accounts after one call and offers nothing', async () => {
		const {id: ownerId, agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.accountNames);

		const refused = await propose(agent, accountNamesFile(['Checking', 'Credit Card'])).expect(422);

		expect(refused.body).toMatchObject({code: 'several_accounts', file: 1});
		expect(await layoutTables().proposals.findBy({accountId: ownerId})).toEqual([
			expect.objectContaining({status: 'failed', failureCode: 'several_accounts', layout: null}),
		]);
		expect(await layoutTables().layouts.countBy({accountId: ownerId})).toBe(0);
	});

	it('imports every row of a table whose account column names one account into one account', async () => {
		const {agent} = await createOwner();
		const file = accountNamesFile(['Checking']);
		await saveLayout(agent, file, ANSWER.accountNames, {bankName: 'Example Budget', currency: 'EUR'});

		const imported = await importFiles(agent, [file])
			.field('accountChoices', JSON.stringify({'Example Budget:EUR': 'new'}))
			.expect(201);

		expect(imported.body).toMatchObject({rowsAdded: 4, accounts: [{name: 'Example Budget EUR', created: true}]});
	});

	it.each([
		{
			name: 'the last line left out',
			closing: ['Total;-26.60'],
			ends: {asProposed: 'lastLine', netAmount: 'lastLine'},
			cut: ['Example Mar'],
		},
		{
			name: 'an amount on the last line',
			closing: [],
			ends: {asProposed: 'lastAmount', netAmount: null},
			cut: ['Example Market;04/03/2026;-9.00;-1'],
		},
	])(
		'asks to check $name when no line break follows it, again after each correction, and refuses a later file cut there without a call',
		async ({closing, ends, cut}) => {
			const {id: ownerId, agent} = await createOwner();
			const header = 'Text;Date;Net;Amount';
			const rows = ['Example Shop;02/03/2026;-11.00;-12.50', 'Example Cafe;03/03/2026;-4.00;-4.10'];
			const lines = [header, ...rows, 'Example Market;04/03/2026;-9.00;-10.00', ...closing];
			const answer = {
				...ANSWER.balance,
				bookingDate: 1,
				amount: {kind: 'signed' as const, column: 3},
				thousandsSeparator: null,
				balance: null,
				description: [0],
			};
			const unended = Buffer.from(lines.join('\n'));
			mapLayout.mockResolvedValueOnce(answer);

			const proposed = await propose(agent, unended).expect(201);

			expect(proposed.body).toMatchObject({endCheck: ends.asProposed, preview: {rowCount: 3}});
			const {mapping} = proposed.body as BankImportLayoutProposal;
			const amountIn = (column: number) => ({
				...mapping,
				columns: mapping.columns.map((entry) => (entry.field === 'amount' ? {...entry, column} : entry)),
			});
			const net = await correct(agent, proposed.body.id, unended, amountIn(3)).expect(200);
			expect(net.body).toMatchObject({endCheck: ends.netAmount, preview: {totals: [{moneyOut: '24.00'}]}});
			const amount = await correct(agent, proposed.body.id, unended, amountIn(4)).expect(200);
			expect(amount.body).toMatchObject({endCheck: ends.asProposed, preview: {totals: [{moneyOut: '26.60'}]}});

			const whole = Buffer.from([...lines, ''].join('\n'));
			mapLayout.mockResolvedValueOnce(answer);
			const ended = await propose(agent, whole).expect(201);
			expect(ended.body).toMatchObject({endCheck: null, preview: {rowCount: 3}});
			await confirm(agent, ended.body.id, {bankName: 'Example Bank', currency: 'EUR'}).expect(201);
			expect((await importFiles(agent, [whole]).expect(201)).body).toMatchObject({rowsAdded: 3});
			const refused = await importFiles(agent, [Buffer.from([header, ...rows, ...cut].join('\n'))]).expect(422);

			expect(refused.body).toMatchObject({code: 'parse_failed', file: 1});
			expect(mapLayout).toHaveBeenCalledTimes(2);
			expect(await layoutTables().proposals.countBy({accountId: ownerId})).toBe(2);
		},
	);

	it.each([
		{
			name: 'lines above the table look',
			code: 'layout_not_mappable',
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
			code: 'layout_not_mappable',
			lines: statementFile('gb/starling/csv-cut-last-line').toString('utf8').trimEnd().split('\n'),
		},
		{
			name: 'last line, cut inside its date, looks',
			code: 'parse_failed',
			ending: '',
			lines: ['Date;Text;Amount', '02/03/2026;Example Shop;-12.50', '03/03/2026;Example Cafe;-4.10', '04/03/'],
		},
		{
			name: 'last line, cut after its date, looks',
			code: 'parse_failed',
			ending: '',
			lines: [
				'Date;Text;Amount',
				'02/03/2026;Example Shop;-12.50',
				'03/03/2026;Example Cafe;-4.10',
				'04/03/2026;Exa',
			],
		},
	])(
		'refuses to work out the columns of a file whose $name like rows, without a call',
		async ({code, lines, ending = '\n'}) => {
			const {id: ownerId, agent} = await createOwner();
			const file = Buffer.from(lines.join('\n') + ending);
			expect((await importFiles(agent, [file]).expect(422)).body).toMatchObject({
				code: 'layout_unknown',
				file: 1,
			});

			const refused = await propose(agent, file).expect(422);

			expect(refused.body).toMatchObject({code, file: 1});
			expect(mapLayout).not.toHaveBeenCalled();
			expect(await layoutTables().proposals.countBy({accountId: ownerId})).toBe(0);
		},
	);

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
			const {id: ownerId, agent} = await createOwner();

			const refused = await propose(agent, file()).expect(status);

			expect(refused.body).toMatchObject({code, file: 1});
			expect(mapLayout).not.toHaveBeenCalled();
			expect(await layoutTables().proposals.countBy({accountId: ownerId})).toBe(0);
		},
	);

	it.each([
		{bankName: ' revolut ', bank: 'Revolut'},
		{bankName: 'REVOLUT', bank: 'Revolut'},
		{bankName: 'Ｒｅｖｏｌｕｔ', bank: 'Revolut'},
		{bankName: 'rabobank', bank: 'Rabobank'},
	])(
		"refuses the bank name $bankName for a layout without accounts, since $bank's own files name no account, and takes another name",
		async ({bankName, bank}) => {
			const {id: ownerId, agent} = await createOwner();
			mapLayout.mockResolvedValueOnce(ANSWER.balance);
			const proposed = await propose(agent, BALANCE_CSV).expect(201);

			const refused = await confirm(agent, proposed.body.id, {bankName, currency: 'GBP'}).expect(400);

			expect(refused.body).toEqual({
				statusCode: 400,
				code: 'bank_name_reserved',
				bank,
				message: `${bank}'s own exports already import into your ${bank} accounts. Name this bank differently.`,
			});
			expect(await layoutTables().layouts.countBy({accountId: ownerId})).toBe(0);
			await confirm(agent, proposed.body.id, {bankName: `${bank} Example`, currency: 'GBP'}).expect(201);
		},
	);

	it("saves a layout under a reserved bank's name when its file names its account", async () => {
		const {agent} = await createOwner();
		mapLayout.mockResolvedValueOnce(ANSWER.debitCredit);
		const proposed = await propose(agent, DEBIT_CREDIT_CSV).expect(201);

		await confirm(agent, proposed.body.id, {bankName: 'Rabobank'}).expect(201);
	});

	it('refuses to save a layout too large to send to the file reader with the others', async () => {
		const {id: ownerId, agent} = await createOwner();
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
		expect(await layoutTables().layouts.countBy({accountId: ownerId})).toBe(0);
	});
});
