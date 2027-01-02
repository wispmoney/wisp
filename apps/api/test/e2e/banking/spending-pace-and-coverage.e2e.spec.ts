import type {
	BankConnection,
	BankImportSummary,
	DataCoverage,
	ScopedPeriodSpending,
	ScopedSpendingPace,
	TestBankAccountInput,
	TestBankTransactionInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {addMonths, lastDayOfCalendarMonth} from '@modules/banking/reports/calendar';

import {
	type CamtEntry,
	EXAMPLE_IBAN,
	OTHER_EXAMPLE_IBAN,
	THIRD_EXAMPLE_IBAN,
	camt053,
} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {mockBankProvider, openBankSession, synchronizeDue} from '../../utils/bank-provider';
import {HOLDER, TO_OWN_ACCOUNT, bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {importFile} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {PACE, PERIOD_SPENDING, cents, euros, scopeTo} from '../../utils/report-utils';
import {createHousehold, listedAmount} from '../../utils/summary-household';

enableFileImportE2e();

const COVERAGE = '/bank-connections/coverage';
const AS_OF = '2026-10-18';
const USUAL_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];

const debit = (bookingDate: string): CamtEntry => ({amount: '5.00', bookingDate, info: 'Example Shop'});

describe('Spending pace and data coverage', () => {
	afterEach(() => jest.restoreAllMocks());

	const syncedOwner = (...accounts: TestBankAccountInput[]) =>
		createOwner({
			signup: {timeZone: 'Europe/Amsterdam'},
			bankData: [{syncedAt: '2026-10-17T08:00:00.000Z', accounts}],
		});
	const accountThrough = (transactionsFetchedThrough: string, transactions: TestBankTransactionInput[] = []) => ({
		name: HOLDER,
		transactionsFetchedThrough,
		transactions,
	});
	const paceOf = async (agent: TestAgent, asOf = AS_OF) =>
		(await agent.get(PACE).query({asOf}).expect(200)).body as ScopedSpendingPace;
	const coverageOf = async (agent: TestAgent, asOf = AS_OF) =>
		(await agent.get(COVERAGE).query({asOf}).expect(200)).body as DataCoverage;

	it('adds up this month through the last covered day against the newest six complete months', async () => {
		await syncedOwner(accountThrough('2026-10-17', [bankRow('2026-10-02', '-999.00')]));
		const history = [
			bankRow('2026-03-10', '-999.00'),
			...USUAL_MONTHS.flatMap((month) => [bankRow(`${month}-05`, '-100.00'), bankRow(`${month}-20`, '-50.00')]),
			bankRow('2026-09-03', '-1000.00', {leftOutOfTotals: true}),
			bankRow('2026-09-04', '-700.00', TO_OWN_ACCOUNT),
			bankRow('2026-09-25', '1800.00', {category: 'INCOME'}),
			bankRow('2026-10-01', '2000.00', {category: 'INCOME'}),
			bankRow('2026-10-02', '-30.00'),
			bankRow('2026-10-15', '-20.00'),
			bankRow('2026-10-16', '-500.00'),
			bankRow('2026-10-16', '400.00', {category: 'INCOME'}),
		];
		const {agent} = await syncedOwner(accountThrough('2026-10-15', history));

		const body = await paceOf(agent);

		expect(body).toMatchObject({
			baseCurrency: 'EUR',
			month: '2026-10',
			daysInMonth: 31,
			lastCoveredDay: '2026-10-15',
			spending: '50.00',
			income: '2000.00',
			usual: {months: USUAL_MONTHS, byLastCoveredDay: '100.00', month: '150.00'},
		});
		expect(body.daily).toHaveLength(15);
		expect(body.daily[1]).toEqual({day: 2, spending: '30.00', cumulative: '30.00'});
		expect(body.daily[14]).toEqual({day: 15, spending: '20.00', cumulative: '50.00'});
		expect(body.usual!.daily).toHaveLength(31);
		expect(body.usual!.daily[19]).toEqual({day: 20, average: '150.00', low: '150.00', high: '150.00'});
	});

	it('splits each day by category and names the days income came in, adding up to the day, the period spending and the list', async () => {
		const {agent} = await createHousehold([
			bankRow('2026-10-06', '-25.00'),
			bankRow('2026-10-06', '-2.00', {category: 'EATING_OUT'}),
			bankRow('2026-10-08', '1.50', {category: 'INCOME'}),
			bankRow('2026-10-12', '-8.00', {category: 'EATING_OUT'}),
		]);
		const connections = (await agent.get('/bank-connections').expect(200)).body as BankConnection[];
		const inEuros = connections
			.flatMap(({bankAccounts}) => bankAccounts)
			.filter(({currency, isHidden}) => currency === 'EUR' && !isHidden)
			.map(({id}) => id);
		const read = async (path: string, accounts: string[]) =>
			(
				await agent
					.get(path)
					.query({
						asOf: AS_OF,
						...scopeTo(...accounts),
						'scope[interval]': 'month',
						'scope[period]': '2026-10-01',
					})
					.expect(200)
			).body as unknown;
		const totalOf = (amounts: string[]) => euros(amounts.reduce((sum, amount) => sum + cents(amount), 0));

		const chosen = (await read(PACE, inEuros)) as ScopedSpendingPace;
		expect(chosen.categories).toEqual([
			{category: 'TRANSFER_OUT', spending: '50.00', days: [{day: 5, spending: '50.00'}]},
			{category: 'SHOPPING', spending: '25.00', days: [{day: 6, spending: '25.00'}]},
			{
				category: 'GROCERIES',
				spending: '20.00',
				days: [
					{day: 1, spending: '12.30'},
					{day: 3, spending: '7.70'},
				],
			},
			{
				category: 'EATING_OUT',
				spending: '10.00',
				days: [
					{day: 6, spending: '2.00'},
					{day: 12, spending: '8.00'},
				],
			},
			{category: 'UNCATEGORIZED', spending: '3.00', days: [{day: 7, spending: '3.00'}]},
			{category: 'REFUND', spending: '-5.00', days: [{day: 6, spending: '-5.00'}]},
		]);
		expect(chosen.incomeDays).toEqual([{day: 8, income: '2001.50'}]);

		for (const accounts of [[], inEuros]) {
			const pace = (await read(PACE, accounts)) as ScopedSpendingPace;
			const period = (await read(PERIOD_SPENDING, accounts)) as ScopedPeriodSpending;
			expect(pace.categories.map(({category, spending}) => ({category, spending}))).toEqual(
				period.categories.map(({category, spending}) => ({category, spending})),
			);
			for (const {day, spending} of pace.daily)
				expect(
					totalOf(
						pace.categories.flatMap(({days}) =>
							days.filter((one) => one.day === day).map((one) => one.spending),
						),
					),
				).toBe(spending);
			expect(totalOf(pace.incomeDays.map(({income}) => income))).toBe(pace.income);
			expect(pace.firstDate).toBe(period.firstDate);
			expect(pace.firstDate).not.toBeNull();
		}
		const all = (await read(PACE, [])) as ScopedSpendingPace;
		expect(await listedAmount(agent, 'SPENDING', '2026-10-01', AS_OF)).toMatchObject({amount: all.spending});
		expect(all.categories.find(({category}) => category === 'GROCERIES')!.days).toHaveLength(3);
	});

	it('shows no usual pace under two complete months, and nothing of this month before any data covers it', async () => {
		const {agent} = await syncedOwner({
			transactions: [bankRow('2026-09-01', '-80.00'), bankRow('2026-10-03', '-12.00')],
		});

		expect(await paceOf(agent)).toMatchObject({
			lastCoveredDay: null,
			daily: [],
			spending: null,
			income: null,
			usual: null,
		});
	});

	it('counts a month from the first day the sync recorded covering, though nothing was booked on it', async () => {
		const transactions = [bankRow('2026-08-03', '-100.00'), bankRow('2026-09-05', '-300.00')];
		const recorded = await syncedOwner({
			syncCoveredFrom: '2026-08-01',
			syncCoveredThrough: '2026-10-14',
			transactions,
		});
		const unrecorded = await syncedOwner(accountThrough('2026-10-14', transactions));

		expect((await paceOf(recorded.agent)).usual).toMatchObject({months: ['2026-08', '2026-09'], month: '200.00'});
		expect((await paceOf(unrecorded.agent)).usual).toBeNull();
	});

	it('leaves out the days before a reconnect’s sync coverage, and takes a gap nothing records as covered', async () => {
		const transactions = [
			bankRow('2026-01-05', '-10.00'),
			bankRow('2026-03-20', '-20.00'),
			bankRow('2026-06-02', '-30.00'),
		];
		const reconnected = await syncedOwner({
			syncCoveredFrom: '2026-06-02',
			syncCoveredThrough: '2026-10-14',
			transactions,
		});
		const unrecorded = await syncedOwner(accountThrough('2026-10-14', transactions));

		expect((await paceOf(reconnected.agent)).usual?.months).toEqual(['2026-02', '2026-07', '2026-08', '2026-09']);
		expect((await paceOf(unrecorded.agent)).usual?.months).toEqual(USUAL_MONTHS);
	});

	it('leaves out a statement gap’s missing days, including an end cut at sync coverage, until sync covers them', async () => {
		const today = dateInAppTimeZone(new Date());
		const [first, second, third, last] = [-4, -3, -2, -1].map((months) => addMonths(today.slice(0, 7), months));
		const syncedThrough = lastDayOfCalendarMonth(third);
		const statementEnd = lastDayOfCalendarMonth(last);
		const {agent, bankData} = await syncedOwner({
			iban: EXAMPLE_IBAN,
			syncCoveredFrom: `${first}-01`,
			syncCoveredThrough: syncedThrough,
			transactions: [bankRow(`${first}-01`, '-10.00')],
		});
		const [{connectionId, bankAccounts}] = bankData;
		const upload = Buffer.from(
			camt053([
				{
					entries: [debit(addDays(syncedThrough, -6))],
					opening: '100.00',
					openingDate: addDays(syncedThrough, -11),
					closing: '95.00',
					closingDate: addDays(syncedThrough, -1),
				},
				{
					entries: [debit(statementEnd)],
					opening: '80.00',
					openingDate: `${last}-02`,
					closing: '75.00',
					closingDate: statementEnd,
				},
			]),
		);
		const imported = (await importFile(agent, upload)).body as BankImportSummary;
		expect(imported.statementGaps).toEqual([
			expect.objectContaining({bankAccountId: bankAccounts[0].id, from: `${last}-01`, to: `${last}-02`}),
		]);
		expect((await paceOf(agent, today)).usual?.months).toEqual([first, second, third]);

		await openBankSession(await mockBankProvider(), connectionId);
		await synchronizeDue(connectionId);

		expect((await paceOf(agent, today)).usual?.months).toEqual([first, second, third, last]);
	});

	it('leaves a hidden account out of the coverage and the pace', async () => {
		const {agent} = await syncedOwner({
			...accountThrough('2026-10-14', [bankRow('2026-10-02', '-40.00')]),
			hidden: true,
		});

		expect(await coverageOf(agent)).toMatchObject({lastCoveredDay: null, accounts: []});
		expect(await paceOf(agent)).toMatchObject({lastCoveredDay: null, daily: [], spending: null});
	});

	it('refuses a date that is not a calendar date', async () => {
		const {agent} = await createOwner();

		await agent.get(PACE).query({asOf: '2026-02-30'}).expect(400);
		await agent.get(COVERAGE).query({asOf: 'today'}).expect(400);
	});

	describe('coverage', () => {
		const statement = (days: string[]) => Buffer.from(camt053([{entries: days.map(debit)}]));

		it('lists each account’s covered days in the last 30, and its first and last covered day, the first also from before them', async () => {
			const {agent, bankData} = await syncedOwner(
				{syncCoveredFrom: '2026-10-05', syncCoveredThrough: '2026-10-15'},
				{syncCoveredFrom: '2026-10-01', syncCoveredThrough: '2026-10-10'},
			);
			const [synced, skipped] = bankData[0].bankAccounts;
			const other = await syncedOwner(accountThrough('2026-10-17', [bankRow('2026-09-02', '-20.00')]));
			const october = (await importFile(agent, statement(['2026-10-01', '2026-10-09'])))
				.body as BankImportSummary;
			const september = (await importFile(agent, statement(['2026-09-25', '2026-09-28'])))
				.body as BankImportSummary;
			const file = october.accounts[0].id;
			expect(september.accounts.map(({id}) => id)).toEqual([file]);

			const body = await coverageOf(agent);

			expect(body).toEqual({
				from: '2026-09-19',
				to: AS_OF,
				lastCoveredDay: '2026-10-15',
				accounts: expect.arrayContaining([
					{
						bankAccountId: synced.id,
						source: 'sync',
						coveredFrom: '2026-10-05',
						coveredThrough: '2026-10-15',
						ranges: [{from: '2026-10-05', to: '2026-10-15'}],
						balance: null,
					},
					{
						bankAccountId: skipped.id,
						source: 'sync',
						coveredFrom: '2026-10-01',
						coveredThrough: '2026-10-10',
						ranges: [{from: '2026-10-01', to: '2026-10-10'}],
						balance: null,
					},
					{
						bankAccountId: file,
						source: 'file',
						coveredFrom: '2026-09-25',
						coveredThrough: '2026-10-09',
						ranges: [{from: '2026-09-25', to: '2026-10-09'}],
						balance: null,
					},
				]),
			});
			expect(body.accounts).toHaveLength(3);

			const earlier = await coverageOf(agent, '2026-10-08');
			expect(earlier.lastCoveredDay).toBe('2026-10-08');
			expect(earlier.accounts.find(({bankAccountId}) => bankAccountId === file)).toMatchObject({
				coveredThrough: '2026-10-08',
				ranges: [{from: '2026-09-25', to: '2026-10-08'}],
			});

			const theirs = await coverageOf(other.agent);
			expect(theirs).toMatchObject({
				lastCoveredDay: '2026-10-17',
				accounts: [
					{
						bankAccountId: other.bankData[0].bankAccounts[0].id,
						coveredFrom: '2026-09-02',
						coveredThrough: '2026-10-17',
						ranges: [{from: '2026-09-19', to: '2026-10-17'}],
					},
				],
			});
			expect(theirs.accounts).toHaveLength(1);
		});

		it('gives the day each balance starts, which a fetch of earlier days leaves alone, and whether the account held money before', async () => {
			const {agent, bankData} = await syncedOwner(
				{balance: '100.00', ...accountThrough('2026-10-17', [bankRow('2026-01-10', '-10.00')])},
				{balance: '900.00', syncCoveredFrom: '2026-10-02', syncCoveredThrough: '2026-10-17'},
				{balance: '300.00', ...accountThrough('2026-10-17', [bankRow('2026-10-05', '50.00')])},
				{balance: '50.00', ...accountThrough('2026-10-17', [bankRow('2026-10-06', '50.00')])},
				{balance: '0.00'},
			);
			const [oldest, added, withMoney, fromZero, empty] = bankData[0].bankAccounts.map(({id}) => id);
			const addedAt = {createdAt: new Date('2026-10-09T10:00:00.000Z')};
			await bankingRepositories().accountRows.update({id: In([added, withMoney, fromZero, empty])}, addedAt);

			const {accounts} = await coverageOf(agent);
			expect(new Map(accounts.map(({bankAccountId, balance}) => [bankAccountId, balance]))).toEqual(
				new Map([
					[oldest, {from: '2026-01-10', opensWithMoney: false}],
					[added, {from: '2026-10-09', opensWithMoney: true}],
					[withMoney, {from: '2026-10-05', opensWithMoney: true}],
					[fromZero, {from: '2026-10-06', opensWithMoney: false}],
					[empty, {from: '2026-10-09', opensWithMoney: false}],
				]),
			);
		});

		it('leaves out a removed import', async () => {
			const {agent} = await createOwner();
			const october = (await importFile(agent, statement(['2026-10-01', '2026-10-09'])))
				.body as BankImportSummary;
			await importFile(agent, statement(['2026-09-25', '2026-09-28']));
			const file = october.accounts[0].id;

			await agent.delete(`/bank-imports/${october.id}`).expect(204);

			const body = await coverageOf(agent);
			expect(body.accounts.find(({bankAccountId}) => bankAccountId === file)).toEqual({
				bankAccountId: file,
				source: 'file',
				coveredFrom: '2026-09-25',
				coveredThrough: '2026-09-28',
				ranges: [{from: '2026-09-25', to: '2026-09-28'}],
				balance: null,
			});
		});

		it('leaves out the days between statements whose balances do not follow on, and covers each account of an upload through its own last day', async () => {
			const owner = await syncedOwner(accountThrough('2026-10-03', [bankRow('2026-09-26', '-5.00')]));
			const {agent} = owner;
			const [{connectionId, bankAccounts}] = owner.bankData;
			const [kept] = bankAccounts;
			await agent.delete(`/bank-connections/${connectionId}`).send({keepAccounts: true}).expect(204);
			const balances = (opening: string, closing: string, openingDate: string, closingDate: string) => ({
				servicerBic: 'EXAMPLEXX',
				opening,
				closing,
				openingDate,
				closingDate,
			});
			const upload = Buffer.from(
				camt053([
					{entries: [debit('2026-09-21')], ...balances('100.00', '95.00', '2026-09-20', '2026-09-24')},
					{entries: [debit('2026-10-06')], ...balances('80.00', '75.00', '2026-10-06', '2026-10-08')},
					{iban: OTHER_EXAMPLE_IBAN, servicerBic: 'EXAMPLEXX', entries: [debit('2026-10-02')]},
					{iban: THIRD_EXAMPLE_IBAN, servicerBic: 'EXAMPLEXX', entries: []},
				]),
			);
			const imported = (await importFile(agent, upload)).body as BankImportSummary;
			expect(imported.statementGaps).toHaveLength(1);
			const body = await coverageOf(agent);
			const rangesOf = (id: string) => body.accounts.find(({bankAccountId}) => bankAccountId === id)?.ranges;
			const gapped = imported.statementGaps[0].bankAccountId;
			const named = await getApp()
				.get(DataSource)
				.getRepository(BankAccount)
				.findBy({
					iban: In([OTHER_EXAMPLE_IBAN, THIRD_EXAMPLE_IBAN]),
					bankConnection: {accountId: owner.id},
				});
			const second = named.find(({iban}) => iban === OTHER_EXAMPLE_IBAN)!.id;
			const empty = named.find(({iban}) => iban === THIRD_EXAMPLE_IBAN)!.id;
			expect(imported.accounts.map(({id}) => id)).toEqual(expect.arrayContaining([gapped, second, empty]));

			expect(rangesOf(gapped)).toEqual([
				{from: '2026-09-21', to: '2026-09-24'},
				{from: '2026-10-06', to: '2026-10-06'},
			]);
			expect(rangesOf(second)).toEqual([{from: '2026-10-02', to: '2026-10-02'}]);
			expect(body.accounts.find(({bankAccountId}) => bankAccountId === second)?.coveredThrough).toBe(
				'2026-10-02',
			);
			expect(body.accounts.find(({bankAccountId}) => bankAccountId === empty)).toMatchObject({
				coveredFrom: null,
				coveredThrough: null,
				ranges: [],
			});
			expect(rangesOf(kept.id)).toEqual([{from: '2026-09-26', to: '2026-10-03'}]);
		});

		it('ends the pace at an import into a synced account that runs past its last fetch', async () => {
			const {agent, bankData} = await syncedOwner({
				iban: EXAMPLE_IBAN,
				transactionsFetchedThrough: '2026-10-04',
			});
			const imported = (await importFile(agent, statement(['2026-10-02', '2026-10-11'])))
				.body as BankImportSummary;
			expect(imported.accounts.map(({id}) => id)).toEqual([bankData[0].bankAccounts[0].id]);

			const body = await paceOf(agent);

			expect(body).toMatchObject({
				lastCoveredDay: '2026-10-11',
				uncovered: [
					{from: 1, to: 1},
					{from: 12, to: 17},
				],
				spending: '10.00',
			});
			expect(body.daily).toHaveLength(11);
		});
	});
});
