import type {
	BankTransaction,
	ReportScope,
	ScopedBankTransactionsResponse,
	TestBankAccountInput,
	TestBankTransactionInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {bankRow} from './bank-rows';
import {createOwner} from './owner';

export const LIST = '/bank-transactions';
export const AS_OF = '2026-10-18';
export const COMMON_COVERED_DAY = {'scope[countThrough]': 'commonCoveredDay'};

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
			if (rows.length >= page.total) {
				const cents = rows.map(({amountInBaseCurrency}) => Math.round(Number(amountInBaseCurrency) * 100));
				const spent = -cents.filter((amount) => amount < 0).reduce((total, amount) => total + amount, 0);
				return {spent: (spent / 100).toFixed(2), scope: page.scope};
			}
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
