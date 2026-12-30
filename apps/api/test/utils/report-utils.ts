import type {
	BankTransaction,
	ReportScope,
	ScopedBankTransactionsResponse,
	TestBankAccountInput,
	TestBankTransactionInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {bankRow} from './bank-rows';
import {md5} from './md5';
import {createOwner} from './owner';

export const LIST = '/bank-transactions';
export const SUMMARY = `${LIST}/summary`;
export const PACE = `${LIST}/spending-pace`;
export const BREAKDOWN = `${LIST}/breakdown`;
export const TOTALS = `${LIST}/totals`;
export const CASH_FLOW = `${LIST}/cash-flow`;
export const PERIOD_SPENDING = `${LIST}/period-spending`;
export const MERCHANTS = '/merchants';
export const RANKING = `${MERCHANTS}/ranking`;
export const TAG_SPENDING = '/tags/spending';
export const ONE_OFFS = `${LIST}/one-off-purchases`;
export const STANDS_OUT = `${LIST}/stands-out`;
export const BALANCE_TREND = `${LIST}/balance-trend`;
export const RECURRING = '/recurring-series';
export const AS_OF = '2026-10-18';
export const COMMON_COVERED_DAY = {'scope[countThrough]': 'commonCoveredDay'};

export const SCOPED_READS = [
	['summary', `${SUMMARY}?month=2026-10&asOf=${AS_OF}`],
	['spending pace', `${PACE}?asOf=${AS_OF}`],
	['breakdown', `${BREAKDOWN}?interval=month&by=category&from=2026-10-01&to=${AS_OF}&asOf=${AS_OF}`],
	['transaction list', `${LIST}?asOf=${AS_OF}`],
	['cash flow', `${CASH_FLOW}?interval=month&from=2026-10-01&to=${AS_OF}&asOf=${AS_OF}`],
	['balance trend', `${BALANCE_TREND}?interval=month&from=2026-10-01&to=${AS_OF}&asOf=${AS_OF}`],
	['period spending', `${PERIOD_SPENDING}?interval=month&period=2026-10-01&asOf=${AS_OF}`],
	['merchant list', `${MERCHANTS}?asOf=${AS_OF}`],
	['merchant ranking', `${RANKING}?interval=month&period=2026-10-01&asOf=${AS_OF}`],
	[
		'merchant history',
		`/merchants/k_${md5('example market')}/periods?interval=month&from=2026-10-01&to=${AS_OF}&asOf=${AS_OF}`,
	],
	['tag spending', `${TAG_SPENDING}?interval=month&period=2026-10-01&asOf=${AS_OF}`],
	['stands out', `${STANDS_OUT}?asOf=${AS_OF}`],
	['one-off purchases', `${ONE_OFFS}?interval=month&period=2026-10-01&asOf=${AS_OF}`],
	['recurring payments', `${RECURRING}?asOf=${AS_OF}`],
	['recurring summary', `${RECURRING}/summary?asOf=${AS_OF}`],
	['recurring changes', `${RECURRING}/changes?month=2026-10&asOf=${AS_OF}`],
	['expected recurring payments', `${RECURRING}/expected?asOf=${AS_OF}&from=${AS_OF}&to=2026-11-30`],
];

export const NO_TOTALS = {spending: null, income: null, net: null, ownTransfers: null};

/** superagent: writes a list of one without its brackets. */
export const scopeTo = (...bankAccountIds: string[]) => ({
	...COMMON_COVERED_DAY,
	...(bankAccountIds.length > 0 && {'scope[bankAccountIds][]': bankAccountIds}),
});

export const cents = (amount: string) => Math.round(Number(amount) * 100);
export const euros = (value: number) => (value / 100).toFixed(2);

const sum = (rows: BankTransaction[], counted: (amount: number) => boolean) =>
	euros(
		rows
			.map(({amountInBaseCurrency}) => cents(amountInBaseCurrency ?? '0'))
			.filter(counted)
			.reduce((total, amount) => total + Math.abs(amount), 0),
	);
export const spent = (rows: BankTransaction[]) => sum(rows, (amount) => amount < 0);
export const received = (rows: BankTransaction[]) => sum(rows, (amount) => amount > 0);

export function reportReader(agent: TestAgent) {
	async function get<T>(path: string, query: object): Promise<T> {
		return (await agent.get(path).query(query).expect(200)).body as T;
	}

	async function listed(query: object): Promise<{spent: string; scope: ReportScope}> {
		const rows: BankTransaction[] = [];
		for (let pageIndex = 0; ; pageIndex++) {
			const page = await get<ScopedBankTransactionsResponse>(LIST, {
				...query,
				pagination: {pageIndex, pageSize: 5},
			});
			rows.push(...page.transactions);
			if (rows.length >= page.total) return {spent: spent(rows), scope: page.scope};
		}
	}

	async function spentInList(from: string, to: string): Promise<string> {
		return (await listed({asOf: AS_OF, ...COMMON_COVERED_DAY, filter: {date: {from, to}}})).spent;
	}

	return {agent, get, listed, spentInList};
}

export type ReportReader = ReturnType<typeof reportReader>;

export async function createReportOwner(
	transactions: TestBankTransactionInput[],
	account: Partial<TestBankAccountInput> = {},
): Promise<ReportReader> {
	const {agent} = await createOwner({
		bankData: [
			{
				syncedAt: `${AS_OF}T12:00:00.000Z`,
				accounts: [{transactionsFetchedThrough: AS_OF, ...account, transactions}],
			},
		],
	});
	return reportReader(agent);
}

const day = (month: number, dayOfMonth: number) =>
	`2026-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;

export async function createOwnerWithMonthsFromThe25th(): Promise<ReportReader> {
	const months = [1, 2, 3, 4, 5, 6, 7, 8, 9];
	const reader = await createReportOwner(
		[
			bankRow('2026-01-02', '-1.00', {category: 'GROCERIES'}),
			bankRow('2026-01-24', '-1.00', {category: 'GROCERIES'}),
			bankRow('2026-10-14', '-7.00', {category: 'EATING_OUT', tags: [{name: 'Trip', color: 'blue'}]}),
			bankRow('2026-09-18', '-0.60', {category: 'GROCERIES'}),
			...months.slice(1).map((month) => bankRow(day(month, 24), `-${month}.00`, {category: 'GROCERIES'})),
			...months.map((month) => bankRow(day(month, 25), `-${month * 10}.00`, {description: 'Example Shop'})),
		],
		{balance: '1000.00'},
	);
	await reader.agent.patch('/accounts/me').send({monthStartDay: 25}).expect(200);
	return reader;
}
