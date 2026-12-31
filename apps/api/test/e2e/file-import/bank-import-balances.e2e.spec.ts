import type {
	BankAccount as BankAccountReply,
	BankBalanceTrend,
	BankImportList,
	BankImportSummary,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {IsNull} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';

import {EXAMPLE_IBAN, camt053, ofx, statementOf} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {expectValidationMessage} from '../../utils/auth-utils';
import {
	accountReply,
	balanceFields,
	fileConnection,
	importTables,
	removeImport,
	resolveRow,
	setBalance,
} from '../../utils/bank-import-data';
import {
	ARCHIVE,
	ARCHIVE_ROWS,
	CAMT_FILES,
	exampleStatement,
	fileWithRunningBalance,
} from '../../utils/bank-import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';

enableFileImportE2e();

describe('Imported account balances', () => {
	jest.setTimeout(60_000);

	async function marchBalances(agent: TestAgent) {
		const trend = await agent
			.get('/bank-transactions/balance-trend?interval=day&from=2026-03-01&to=2026-03-31&asOf=2026-03-31')
			.expect(200);
		return (trend.body as BankBalanceTrend).periods.map(({end, total}) => [end, total]);
	}

	const backdateEnteredBalance = (accountId: string, statedBalanceDate: string) =>
		importTables().bankAccounts.update({id: accountId}, {statedBalanceDate});

	it('goes on from a statement’s closing balance when a later file of that day brings a payment and its running balance', async () => {
		const {agent} = await createOwner();
		const statement = statementOf({
			opens: ['2026-03-01', '900.00'],
			closes: ['2026-03-04', '870.00'],
			rows: [['2026-03-04', '-30.00']],
		});
		const {body} = await importFile(agent, Buffer.from(camt053([statement])));
		const [{id: accountId}] = (body as BankImportSummary).accounts;
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '870.00000000'});

		const later = await importFile(agent, fileWithRunningBalance(870, [['2026-03-04', 20]]));

		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '890.00000000'});
		expect(await marchBalances(agent)).toContainEqual(['2026-03-04', '890.00']);

		await removeImport(agent, later.body.id);
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '870.00000000'});
	});

	it('takes the closing balance of a newer statement without an opening one over an older running balance of its day once it brings another payment', async () => {
		const {agent} = await createOwner();
		const {body} = await importFile(agent, fileWithRunningBalance(534, [['2026-03-04', -7]]));
		const [{id: accountId}] = (body as BankImportSummary).accounts;
		const statementWith = (payments: string[]) => ofx(EXAMPLE_IBAN, {payments, balanceOn: '2026-03-04'});

		await importFile(agent, statementWith(['2026-03-04']));

		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '527.00000000'});

		const later = await importFile(agent, statementWith(['2026-03-04', '2026-03-04']));

		expect(later.body).toMatchObject({rowsAdded: 1});
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '520.00000000'});
		expect(await marchBalances(agent)).toContainEqual(['2026-03-04', '520.00']);

		await removeImport(agent, later.body.id);
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '527.00000000'});
	});

	it('counts an entered balance from its own day on when a statement ends that day and a later file brings a payment', async () => {
		const {id: ownerId, agent} = await createOwner();
		const statement = statementOf({
			opens: ['2026-03-01', '950.00'],
			closes: ['2026-03-10', '900.00'],
			rows: [
				['2026-03-05', '-30.00'],
				['2026-03-10', '-20.00'],
			],
		});
		const {body} = await importFile(agent, Buffer.from(camt053([statement])));
		const [{id: accountId}] = (body as BankImportSummary).accounts;
		await setBalance(agent, (await fileConnection(ownerId))!.id, accountId, '700.00').expect(200);
		await backdateEnteredBalance(accountId, '2026-03-10');

		await importFile(agent, exampleStatement([{amount: '-10.00', bookingDate: '2026-03-20'}]));

		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '690.00000000'});
		const days = Object.fromEntries(await marchBalances(agent));
		expect(days).toMatchObject({
			'2026-03-05': '920.00',
			'2026-03-09': '920.00',
			'2026-03-10': '700.00',
			'2026-03-19': '700.00',
			'2026-03-20': '690.00',
		});
	});

	it("gives an imported-files account the last closing balance its statements state, which the balance trend's history follows through the last day they cover", async () => {
		const {agent} = await createOwner();

		const first = await importFile(agent, ARCHIVE);

		const accountId = (first.body as BankImportSummary).accounts[0].id;
		expect(first.body).toMatchObject({accountsWithoutBalance: []});
		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '2570.56000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-04T00:00:00.000Z'),
		});
		expect(await accountReply(agent, accountId)).toMatchObject({
			currentBalanceAmount: '2570.56000000',
			balanceUpdatedAt: '2026-03-04T00:00:00.000Z',
			balanceSource: 'file',
			latestBalances: [],
		});
		const archiveDays = await marchBalances(agent);
		expect(archiveDays).toEqual([
			['2026-03-02', '2637.50'],
			['2026-03-03', '2637.50'],
			['2026-03-04', '2570.56'],
		]);

		const later = await importFile(agent, CAMT_FILES[3]);

		expect(later.body).toMatchObject({rowsAdded: 1, accountsWithoutBalance: []});
		expect(await balanceFields(accountId)).toMatchObject({
			currentBalanceAmount: '2545.61000000',
			balanceUpdatedAt: new Date('2026-03-05T00:00:00.000Z'),
		});
		const laterDays = await marchBalances(agent);
		expect(laterDays).toEqual([...archiveDays, ['2026-03-05', '2545.61']]);

		await removeImport(agent, later.body.id);

		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '2570.56000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-04T00:00:00.000Z'),
		});
		expect(await marchBalances(agent)).toEqual(archiveDays);

		await removeImport(agent, first.body.id);

		expect(await importTables().bankAccounts.findOneBy({id: accountId})).toBeNull();
		expect(await accountReply(agent, accountId)).toBeUndefined();
		expect(await marchBalances(agent)).toEqual([]);
	});

	it.each([['2570.561'], ['2,570.56'], ['1e3'], [''], ['+5.00'], [2570.56], [null]])(
		'refuses %j as the balance of an imported account',
		async (amount) => {
			const {id: ownerId, agent} = await createOwner();
			const imported = await importFile(agent, exampleStatement([{amount: '-10.00', bookingDate: '2026-03-14'}]));
			const accountId = (imported.body as BankImportSummary).accounts[0].id;
			const connectionId = (await fileConnection(ownerId))!.id;

			const refused = await setBalance(agent, connectionId, accountId, amount).expect(400);

			expectValidationMessage(refused, /at most two decimals/);
			expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: null});
		},
	);

	it('derives the same balance history from statements without balances once the owner enters the balance of today', async () => {
		const withBalances = await createOwner();
		await importFile(withBalances.agent, ARCHIVE);
		const {id: ownerId, agent} = await createOwner({signup: {timeZone: 'Pacific/Auckland'}});
		const other = await createOwner();
		const sameBookings = exampleStatement(
			ARCHIVE_ROWS.map(({bookingDate, valueDate, amount, entryReference}) => ({
				amount: amount.slice(0, -6),
				bookingDate,
				valueDate,
				reference: entryReference,
			})),
		);

		const imported = await importFile(agent, sameBookings);

		const accountId = (imported.body as BankImportSummary).accounts[0].id;
		expect(imported.body).toMatchObject({
			rowsAdded: 7,
			accountsWithoutBalance: [{id: accountId, name: 'NL91 ABNA 0417 1643 00', currency: 'EUR'}],
		});
		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: null,
			currentBalanceType: null,
			balanceUpdatedAt: null,
		});
		expect(await accountReply(agent, accountId)).toMatchObject({balanceSource: null});
		expect(await marchBalances(agent)).toEqual([]);
		const connectionId = (await fileConnection(ownerId))!.id;
		await setBalance(other.agent, connectionId, accountId, '1.00').expect(
			404,
			refusal(404, 'bank_account_not_found'),
		);
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: null});

		const stated = await setBalance(agent, connectionId, accountId, '2570.56').expect(200);

		const today = dateInTimeZone(new Date(), 'Pacific/Auckland');
		expect(stated.body).toMatchObject({
			id: accountId,
			currentBalanceAmount: '2570.56000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: `${today}T00:00:00.000Z`,
			balanceSource: 'stated',
			latestBalances: [],
		} satisfies Partial<BankAccountReply>);
		expect(await importTables().bankAccounts.findOneByOrFail({id: accountId})).toMatchObject({
			statedBalanceAmount: '2570.56000000',
			statedBalanceDate: today,
		});
		expect(await marchBalances(agent)).toEqual(await marchBalances(withBalances.agent));
		const history = await agent.get('/bank-imports').expect(200);
		expect((history.body as BankImportList).imports[0]).toMatchObject({
			id: imported.body.id,
			accountsWithoutBalance: [],
		});
	});

	it('moves an entered balance by exactly the rows booked after the day it was entered, until a statement dated after it states one', async () => {
		const {id: ownerId, agent} = await createOwner();
		const first = await importFiles(agent, [
			exampleStatement([{amount: '-1.00', bookingDate: '2026-03-02', reference: 'R-1'}]),
		]).expect(201);
		const accountId = (first.body as BankImportSummary).accounts[0].id;
		const connectionId = (await fileConnection(ownerId))!.id;
		await setBalance(agent, connectionId, accountId, '100.00').expect(200);
		await backdateEnteredBalance(accountId, '2026-03-10');

		await importFiles(agent, [
			exampleStatement([{amount: '-2.00', bookingDate: '2026-03-05', reference: 'R-2'}]),
		]).expect(201);

		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '100.00000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-10T00:00:00.000Z'),
		});

		const later = await importFiles(agent, [
			exampleStatement([
				{amount: '-20.00', bookingDate: '2026-03-12', reference: 'R-3'},
				{amount: '5.00', bookingDate: '2026-03-15', reference: 'R-4'},
				{amount: '-11.00', bookingDate: null, valueDate: '2026-03-14'},
				{amount: '-11.00', bookingDate: '2026-03-16'},
			]),
		]).expect(201);

		expect(later.body).toMatchObject({rowsAdded: 4, accountsWithoutBalance: []});
		expect(
			await importTables().transactions.findOneByOrFail({importId: later.body.id, valueDate: '2026-03-14'}),
		).toMatchObject({
			bookingDate: '2026-03-14',
			bookingDateFilled: true,
		});
		expect(await balanceFields(accountId)).toMatchObject({
			currentBalanceAmount: '63.00000000',
			balanceUpdatedAt: new Date('2026-03-16T00:00:00.000Z'),
		});
		expect(await accountReply(agent, accountId)).toMatchObject({
			balanceSource: 'stated',
			balanceSourceDate: '2026-03-10',
		});

		const doubtful = await importFiles(agent, [
			exampleStatement([{amount: '-11.00', bookingDate: '2026-03-15'}]),
		]).expect(201);
		expect(doubtful.body).toMatchObject({rowsAdded: 0, rowsDoubtful: 1});
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '63.00000000'});
		const [row] = (await agent.get(`/bank-imports/${doubtful.body.id}/doubtful-rows`).expect(200)).body;
		await resolveRow(agent, doubtful.body.id, row.id, {decision: 'new'}).expect(200);
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '52.00000000'});

		await importFiles(agent, [
			exampleStatement([{amount: '-10.00', bookingDate: '2026-03-08', reference: 'R-5'}], {
				opening: '1000.00',
				closing: '990.00',
			}),
		]).expect(201);
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '52.00000000'});
		expect(await accountReply(agent, accountId)).toMatchObject({
			balanceSource: 'stated',
			balanceSourceDate: '2026-03-10',
		});

		await importFiles(agent, [
			exampleStatement([{amount: '-30.00', bookingDate: '2026-03-17', reference: 'R-6'}], {
				opening: '930.00',
				closing: '900.00',
			}),
		]).expect(201);

		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '900.00000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-17T00:00:00.000Z'),
		});
		expect(await accountReply(agent, accountId)).toMatchObject({
			currentBalanceAmount: '900.00000000',
			balanceSource: 'file',
			balanceSourceDate: '2026-03-17',
		});

		await setBalance(agent, connectionId, accountId, '75.00').expect(200);
		expect(await accountReply(agent, accountId)).toMatchObject({
			currentBalanceAmount: '75.00000000',
			balanceSource: 'stated',
			balanceSourceDate: (await importTables().bankAccounts.findOneByOrFail({id: accountId})).statedBalanceDate,
		});
	});

	it("takes the closing balance a statement of any bank states when its rows' order is unknown, until its import is removed", async () => {
		const {agent} = await createOwner();
		const stated = exampleStatement(
			[
				{amount: '-10.00', bookingDate: '2026-10-05', reference: 'R1'},
				{amount: '-20.00', bookingDate: '2026-10-06', reference: 'R2'},
			],
			{
				servicerBic: 'EXAMPLEXX',
				opening: '100.00',
				closing: '70.00',
				openingDate: '2026-10-05',
				closingDate: '2026-10-06',
			},
		);

		const first = await importFile(agent, stated);

		const accountId = (first.body as BankImportSummary).accounts[0].id;
		expect(first.body).toMatchObject({rowsAdded: 2, accountsWithoutBalance: [], statementGaps: []});
		expect(
			await importTables().transactions.countBy({bankAccountId: accountId, balanceAfterAmount: IsNull()}),
		).toBe(2);
		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '70.00000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-10-06T00:00:00.000Z'),
		});
		expect(await accountReply(agent, accountId)).toMatchObject({balanceSource: 'file'});

		const later = await importFiles(agent, [
			exampleStatement([{amount: '-5.00', bookingDate: '2026-10-08', reference: 'R3'}], {
				servicerBic: 'EXAMPLEXX',
			}),
		]).expect(201);
		expect(later.body).toMatchObject({rowsAdded: 1, accountsWithoutBalance: []});
		expect(await balanceFields(accountId)).toMatchObject({
			currentBalanceAmount: '65.00000000',
			balanceUpdatedAt: new Date('2026-10-08T00:00:00.000Z'),
		});

		await removeImport(agent, first.body.id);

		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: null,
			currentBalanceType: null,
			balanceUpdatedAt: null,
		});
	});
});
