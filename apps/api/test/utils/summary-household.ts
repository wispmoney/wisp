import type {BankTransactionsResponse, TestBankTransactionInput} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {HOLDER, TO_OWN_ACCOUNT, bankRow, createOwnerReportingIn} from './bank-rows';
import {bankingRepositories} from './banking-repositories';
import {createOwner} from './owner';
import {LIST, cents, euros} from './report-utils';

const EXCHANGED = {category: null, description: 'Exchanged to GBP'} as const;

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route needs a date on every row, and a bank can send a pending one without any.
export async function removeDates(transactionId: string): Promise<void> {
	await bankingRepositories().transactionRows.update(transactionId, {
		bookingDate: null,
		bookingDateFilled: false,
		valueDate: null,
		valueDateFilled: false,
		transactionDate: null,
	});
}

export const undatedRow = (amount: string): TestBankTransactionInput => ({
	...bankRow('2026-10-18', amount),
	bookingDate: null,
	transactionDate: '2026-10-18',
	pending: true,
});

/** An owner with rows from July to October 2026 in euros and pounds, own transfers, an exchange and hidden accounts. */
export async function createHousehold(more: TestBankTransactionInput[] = []) {
	const {agent, bankData} = await createOwnerReportingIn('EUR', [
		{
			accounts: [
				{
					name: HOLDER,
					syncCoveredFrom: '2026-07-01',
					syncCoveredThrough: '2027-03-01',
					transactionsFetchedThrough: '2027-03-01',
					transactions: [
						undatedRow('-20.00'),
						bankRow('2026-07-05', '-20.00', {category: 'GROCERIES'}),
						bankRow('2026-07-10', '1000.00', {category: 'INCOME'}),
						bankRow('2026-07-20', '-100.00', {category: 'GROCERIES'}),
						bankRow('2026-08-18', '-30.00', {category: 'GROCERIES'}),
						bankRow('2026-08-31', '-300.00'),
						bankRow('2026-09-01', '-60.00', {category: 'TRANSFER_OUT'}),
						bankRow('2026-09-30', '-15.00', {category: 'GROCERIES'}),
						bankRow('2026-10-01', '-12.30', {category: 'GROCERIES', description: 'Example filter match'}),
						bankRow('2026-10-03', '-7.70', {category: 'GROCERIES'}),
						bankRow('2026-10-05', '-50.00', {category: 'TRANSFER_OUT'}),
						bankRow('2026-10-06', '5.00', {category: 'REFUND'}),
						bankRow('2026-10-07', '-3.00', {category: null}),
						bankRow('2026-10-08', '2000.00', {category: 'INCOME'}),
						bankRow('2026-10-09', '-100.00', TO_OWN_ACCOUNT),
						bankRow('2026-10-09', '100.00', TO_OWN_ACCOUNT),
						bankRow('2026-10-10', '-40.00', EXCHANGED),
						bankRow('2026-10-12', '-9.99', {currency: 'CHF'}),
						bankRow('2026-10-19', '-1000.00', {category: 'GROCERIES'}),
						...more,
					],
				},
				{currency: 'GBP', hidden: true, transactions: [bankRow('2026-10-10', '34.00', EXCHANGED)]},
			],
		},
		{
			accounts: [
				{
					currency: 'GBP',
					transactions: [
						bankRow('2026-10-02', '-10.00', {
							category: 'GROCERIES',
							instructedAmount: '11.60',
							instructedCurrency: 'EUR',
						}),
					],
				},
			],
		},
		{
			accounts: [
				{
					hidden: true,
					transactions: [
						bankRow('2026-10-03', '-500.00', {category: 'GROCERIES'}),
						bankRow('2026-10-08', '700.00', {category: 'INCOME'}),
						bankRow('2026-10-09', '-300.00', TO_OWN_ACCOUNT),
					],
				},
			],
		},
	]);
	const {transactionIds} = bankData[0].bankAccounts[0];
	await removeDates(transactionIds[0]);
	return {agent, moreIds: transactionIds.slice(transactionIds.length - more.length)};
}

/** An owner whose bank data starts in September 2026. */
export async function createSeptemberOwner(more: TestBankTransactionInput[] = []) {
	const {agent, bankData} = await createOwner({
		bankData: [
			{
				accounts: [
					{
						syncCoveredFrom: '2026-09-01',
						syncCoveredThrough: '2026-10-18',
						transactionsFetchedThrough: '2026-10-18',
						transactions: [
							bankRow('2026-09-10', '-40.00', {category: 'GROCERIES'}),
							bankRow('2026-09-12', '25.00', {category: null}),
							bankRow('2026-10-02', '-999.00', {category: 'GROCERIES'}),
							...more,
						],
					},
				],
			},
		],
	});
	return {agent, bankAccountId: bankData[0].bankAccounts[0].id};
}

export async function listedAmount(
	agent: TestAgent,
	cashFlow: 'SPENDING' | 'INCOME',
	from: string,
	to: string,
	filter: Record<string, string> = {},
) {
	const {body} = await agent
		.get(LIST)
		.query({
			'filter[cashFlows][]': cashFlow,
			'filter[baseAmount]': 'PRESENT',
			'filter[date][from]': from,
			'filter[date][to]': to,
			'pagination[pageSize]': '100',
			...filter,
		})
		.expect(200);
	const {transactions, total} = body as BankTransactionsResponse;
	const sum = transactions.reduce((sum, {amountInBaseCurrency}) => sum + cents(amountInBaseCurrency!), 0);
	return {amount: euros(cashFlow === 'SPENDING' ? -sum : sum), count: total};
}
