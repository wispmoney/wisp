import type {ScopedBankBalanceTrend, TestBankAccountInput} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {EXAMPLE_IBAN, camt053, statementOf} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {importTables} from '../../utils/bank-import-data';
import {bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {listenOnLoopback} from '../../utils/http-server';
import {importFiles} from '../../utils/import-utils';
import {connectMcpClient, createAccessToken} from '../../utils/mcp-utils';
import {createOwner} from '../../utils/owner';
import {AS_OF, BALANCE_TREND, scopeTo} from '../../utils/report-utils';

enableFileImportE2e();

const SHOWN: TestBankAccountInput = {
	balance: '1000.00',
	transactionsFetchedThrough: '2026-09-05',
	transactions: [bankRow('2026-08-03', '-10.00')],
};
const LONGER: TestBankAccountInput = {
	balance: '300.00',
	transactionsFetchedThrough: '2026-10-15',
	transactions: [bankRow('2026-08-10', '500.00'), bankRow('2026-10-02', '-200.00')],
};

async function trendOf(agent: TestAgent, ...bankAccountIds: string[]): Promise<ScopedBankBalanceTrend> {
	const {body} = await agent
		.get(BALANCE_TREND)
		.query({interval: 'month', from: '2026-08-01', to: AS_OF, asOf: AS_OF, ...scopeTo(...bankAccountIds)})
		.expect(200);
	return body;
}

const linesOf = ({periods}: ScopedBankBalanceTrend) =>
	periods.map(({end, total, accounts}) => [end, total, ...accounts.map(({ownBalance}) => ownBalance)]);

describe('Balance trend of one named account', () => {
	it.each([
		['beside a shown account whose data ends earlier', [SHOWN]],
		['with no shown account', []],
	])(
		'gives a hidden account its own line through its own last covered day %s, and no total counts it',
		async (_, shown) => {
			const {agent, bankData} = await createOwner({
				bankData: [{accounts: [...shown, {...LONGER, hidden: true}]}],
			});
			const ids = bankData[0].bankAccounts.map(({id}) => id);
			const hidden = ids.at(-1)!;

			const trend = await trendOf(agent, hidden.toUpperCase());

			expect(linesOf(trend)).toEqual([
				['2026-08-31', null, '500.00'],
				['2026-09-30', null, '500.00'],
				['2026-10-15', null, '300.00'],
			]);
			expect(trend.scope).toEqual({
				bankAccountIds: [hidden],
				from: '2026-08-01',
				through: '2026-10-15',
				heldBackBy: [{bankAccountId: hidden, coveredThrough: '2026-10-15'}],
				outOfDate: [],
				newAccounts: [{bankAccountId: hidden, coveredFrom: '2026-08-10'}],
				laterAccounts: [],
				missingDays: [],
			});

			const total = await trendOf(agent);
			expect(total.scope.bankAccountIds).toEqual(ids.slice(0, -1));
			expect(total.periods.map((period) => period.total)).toEqual(
				shown.map(() => '1000.00').flatMap((all) => [all, all]),
			);
		},
	);

	it('ends the line of an account without a successful fetch on the later of its newest transaction and the day its balance is from', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						SHOWN,
						{
							balance: '300.00',
							transactions: [bankRow('2026-08-10', '500.00'), bankRow('2026-10-02', '-200.00')],
						},
					],
				},
			],
		});
		const [, {id}] = bankData[0].bankAccounts;
		const {accountRows} = bankingRepositories();
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": no request can date a balance or undo a fetch.
		const balanceOf = (day: string) =>
			accountRows.update(id, {
				transactionsFetchedThrough: null,
				balanceUpdatedAt: new Date(`${day}T10:00:00.000Z`),
			});

		await balanceOf('2026-10-12');
		const trend = await trendOf(agent, id);
		expect(linesOf(trend)).toEqual([
			['2026-08-31', '500.00', '500.00'],
			['2026-09-30', '500.00', '500.00'],
			['2026-10-12', '300.00', '300.00'],
		]);
		expect(trend.scope.newAccounts).toEqual([{bankAccountId: id, coveredFrom: '2026-08-10'}]);

		await balanceOf('2026-09-20');
		expect((await trendOf(agent, id)).scope.through).toBe('2026-10-02');
		expect((await trendOf(agent)).scope).toMatchObject({
			through: '2026-09-05',
			outOfDate: expect.arrayContaining([{bankAccountId: id, coveredThrough: null}]),
		});
	});

	it('keeps the days missing between two statements of a hidden account when the range starts among them', async () => {
		const {agent} = await createOwner();
		const statements = [
			statementOf(
				{opens: ['2026-07-01', '100.00'], closes: ['2026-07-20', '90.00'], rows: [['2026-07-10', '-10.00']]},
				{iban: EXAMPLE_IBAN},
			),
			statementOf(
				{
					opens: ['2026-09-10', '40.00'],
					closes: ['2026-10-15', '60.00'],
					rows: [
						['2026-09-12', '15.00'],
						['2026-10-15', '5.00'],
					],
				},
				{iban: EXAMPLE_IBAN},
			),
		];
		await importFiles(
			agent,
			statements.map((statement) => Buffer.from(camt053([statement]))),
		).expect(201);
		const account = await importTables().bankAccounts.findOneOrFail({
			where: {iban: EXAMPLE_IBAN},
			relations: {bankConnection: true},
		});
		await agent
			.patch(`/bank-connections/${account.bankConnection.id}/accounts/${account.id}`)
			.send({isHidden: true})
			.expect(200);

		const {periods, scope, knownDays} = await trendOf(agent, account.id);

		expect(periods.map(({end, accounts}) => [end, accounts[0].ownBalance, accounts[0].unknown])).toEqual([
			['2026-08-31', null, false],
			['2026-09-30', '55.00', false],
			['2026-10-15', '60.00', false],
		]);
		expect(scope).toMatchObject({
			newAccounts: [],
			missingDays: [{bankAccountId: account.id, from: '2026-08-01', to: '2026-09-09'}],
		});
		expect(knownDays).toEqual({from: '2026-07-10', to: '2026-10-15'});
		expect((await trendOf(agent)).knownDays).toBeNull();
	});

	it('carries on one account, hidden or not, several or the total after the last day they all cover, only when asked, which the AI assistant doesn’t', async () => {
		const outdated = (balance: string, through: string): TestBankAccountInput => ({
			balance,
			transactionsFetchedThrough: through,
			transactions: [bankRow('2026-08-03', '-10.00')],
		});
		const {agent, credentials, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						outdated('70.00', '2026-08-20'),
						outdated('30.00', '2026-08-25'),
						{...outdated('5.00', '2026-08-15'), hidden: true},
					],
				},
			],
		});
		const [older, newer, hidden] = bankData[0].bankAccounts.map(({id}) => id);
		const query = {interval: 'month', from: '2026-08-01', to: AS_OF, asOf: AS_OF};
		const endsOf = ({periods, scope}: ScopedBankBalanceTrend) => ({
			ends: periods.map(({end, total, accounts}) => [end, total ?? accounts[0].ownBalance]),
			through: scope.through,
			outOfDate: Object.fromEntries(scope.outOfDate.map((one) => [one.bankAccountId, one.coveredThrough])),
		});
		const carriedOn = async (...ids: string[]) => {
			const {body} = await agent
				.get(BALANCE_TREND)
				.query({...query, ...scopeTo(...ids), afterCoveredDays: 'carryOn'})
				.expect(200);
			return endsOf(body as ScopedBankBalanceTrend);
		};
		const goingOn = (balance: string) => [
			['2026-08-31', balance],
			['2026-09-30', balance],
			[AS_OF, balance],
		];

		for (const [id, balance, through] of [
			[older, '70.00', '2026-08-20'],
			[hidden, '5.00', '2026-08-15'],
		]) {
			expect(await carriedOn(id)).toEqual({
				ends: [[through, balance], ...goingOn(balance)],
				through,
				outOfDate: {[id]: through},
			});
			expect(endsOf(await trendOf(agent, id))).toEqual({
				ends: [[through, balance]],
				through,
				outOfDate: {[id]: through},
			});
		}

		const together = {
			ends: [['2026-08-25', '100.00']],
			through: '2026-08-25',
			outOfDate: {[older]: '2026-08-20', [newer]: '2026-08-25'},
		};
		expect(endsOf(await trendOf(agent))).toEqual(together);
		expect(endsOf(await trendOf(agent, older, newer))).toEqual(together);
		for (const ids of [[], [older, newer]])
			expect(await carriedOn(...ids)).toEqual({...together, ends: [...together.ends, ...goingOn('100.00')]});

		await listenOnLoopback();
		const {token} = await createAccessToken({agent, credentials});
		const {client, call} = await connectMcpClient(token);
		expect(endsOf(await call('balance_trend', query))).toEqual(together);
		await client.close();
	});

	it('carries on the balance of the last covered day unchanged, whatever was booked or reported after it', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							balance: '100.00',
							transactionsFetchedThrough: '2026-08-01',
							transactions: [bankRow('2026-07-20', '30.00'), bankRow('2026-08-05', '-20.00')],
						},
						{balance: '12.00'},
					],
				},
			],
		});
		const [{id}, {id: withoutPayments}] = bankData[0].bankAccounts;
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": no request can date a balance.
		await bankingRepositories().accountRows.update([id, withoutPayments], {
			balanceUpdatedAt: new Date('2026-08-06T10:00:00.000Z'),
		});
		const carried = async (interval: string, from: string, named = id) => {
			const {body} = await agent
				.get(BALANCE_TREND)
				.query({interval, from, to: AS_OF, asOf: AS_OF, ...scopeTo(named), afterCoveredDays: 'carryOn'})
				.expect(200);
			return linesOf(body as ScopedBankBalanceTrend);
		};

		expect(await carried('month', '2026-07-01')).toEqual([
			['2026-07-31', '120.00', '120.00'],
			['2026-08-01', '120.00', '120.00'],
			['2026-08-31', '120.00', '120.00'],
			['2026-09-30', '120.00', '120.00'],
			[AS_OF, '120.00', '120.00'],
		]);
		const [first, ...later] = await carried('day', '2026-08-01');
		expect(first).toEqual(['2026-08-01', '120.00', '120.00']);
		expect(later).toHaveLength(78);
		expect(new Set(later.map(([, total, own]) => `${total} ${own}`))).toEqual(new Set(['120.00 120.00']));
		expect(await carried('month', '2026-09-01')).toEqual([
			['2026-09-30', '120.00', '120.00'],
			[AS_OF, '120.00', '120.00'],
		]);
		expect(await carried('month', '2026-08-01', withoutPayments)).toEqual([[AS_OF, '12.00', '12.00']]);

		const chosen = async (from: string, to: string) => {
			const period = {
				'scope[interval]': 'custom',
				'scope[period]': from,
				'scope[to]': to,
			};
			const {body} = await agent
				.get(BALANCE_TREND)
				.query({interval: 'month', asOf: AS_OF, ...scopeTo(id), ...period, afterCoveredDays: 'carryOn'})
				.expect(200);
			return (body as ScopedBankBalanceTrend).periods.map(({start, end}) => [start, end]);
		};
		expect(await chosen('2026-08-10', '2026-08-20')).toEqual([['2026-08-10', '2026-08-20']]);
		expect(await chosen('2026-07-25', '2026-08-20')).toEqual([
			['2026-07-25', '2026-07-31'],
			['2026-08-01', '2026-08-01'],
			['2026-08-02', '2026-08-20'],
		]);
	});

	it('goes on to today’s total while one account is behind: the others move, it keeps the balance of its last covered day', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							balance: '2000.00',
							transactionsFetchedThrough: AS_OF,
							transactions: [bankRow('2026-08-03', '10.00'), bankRow('2026-10-12', '1500.00')],
						},
						{
							balance: '300.00',
							transactionsFetchedThrough: '2026-10-05',
							transactions: [bankRow('2026-08-03', '-40.00')],
						},
					],
				},
			],
		});
		const [, behind] = bankData[0].bankAccounts.map(({id}) => id);
		const {body} = await agent
			.get(BALANCE_TREND)
			.query({
				interval: 'month',
				from: '2026-09-01',
				to: AS_OF,
				asOf: AS_OF,
				...scopeTo(),
				afterCoveredDays: 'carryOn',
			})
			.expect(200);
		const {periods, scope} = body as ScopedBankBalanceTrend;

		expect(periods.map(({start, end, complete, total}) => [start, end, complete, total])).toEqual([
			['2026-09-01', '2026-09-30', true, '800.00'],
			['2026-10-01', '2026-10-05', false, '800.00'],
			['2026-10-06', AS_OF, false, '2300.00'],
		]);
		expect(scope).toMatchObject({
			through: '2026-10-05',
			heldBackBy: [{bankAccountId: behind, coveredThrough: '2026-10-05'}],
		});
	});
});
