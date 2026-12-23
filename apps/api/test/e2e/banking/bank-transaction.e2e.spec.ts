import type {BankTransaction, BankTransactionsResponse, TestBankTransactionInput} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';

import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {getApp} from '../../setup/e2e.setup';
import {mockBankProvider} from '../../utils/bank-provider';
import {bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {createOwner, storeBankData} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {LIST} from '../../utils/report-utils';
import {connectSyncedBank} from '../../utils/synced-bank';

const COFFEE = bankRow('2026-08-26', '-4.50', {
	transactionDate: '2026-08-24',
	description: 'Coffee shop',
	counterpartyName: 'Cafe',
	category: null,
});
const GROCERIES = bankRow('2026-08-25', '-30.00', {
	description: 'Groceries',
	counterpartyName: 'Market',
	category: null,
});
const SALARY = bankRow('2026-08-20', '100.00', {description: 'Salary', counterpartyName: 'Employer', category: null});
const TRANSFER = bankRow('2026-08-10', '20.00', {description: 'Transfer', counterpartyName: 'Savings', category: null});

const SENT_COFFEE: EnableBankingTransaction = {
	providerTransactionId: 'provider-transaction-coffee',
	entryReference: 'provider-entry-coffee',
	status: 'BOOK',
	transactionDate: '2026-08-24',
	bookingDate: '2026-08-26',
	valueDate: '2026-08-26',
	amount: '4.50',
	currency: 'EUR',
	creditDebitIndicator: 'DBIT',
	bankTransactionCode: 'PMNT',
	bankTransactionSubCode: 'CARD',
	bankTransactionDescription: 'Card payment',
	description: 'Coffee shop',
	counterpartyName: 'Cafe',
	merchantCategoryCode: '5814',
	remittanceInformation: 'Morning coffee',
	balanceAfterAmount: '100.50',
	balanceAfterCurrency: 'EUR',
	instructedAmount: '4.50',
	instructedCurrency: 'USD',
	exchangeRate: '0.9234',
	exchangeRateUnitCurrency: 'USD',
	exchangeRateType: 'SPOT',
	referenceNumber: 'reference-coffee',
	referenceNumberScheme: 'RF',
};
const SHOWN_COFFEE = {
	date: '2026-08-24',
	transactionDate: '2026-08-24',
	bookingDate: '2026-08-26',
	amount: '-4.50000000',
	direction: 'EXPENSE',
	transactionType: 'CARD_PAYMENT',
	providerTransactionDescription: 'Card payment',
	balanceAfterAmount: '100.50000000',
	balanceAfterCurrency: 'EUR',
	instructedAmount: '4.50000000',
	instructedCurrency: 'USD',
	exchangeRate: '0.923400000000000000',
	exchangeRateUnitCurrency: 'USD',
	exchangeRateType: 'SPOT',
	referenceNumber: 'reference-coffee',
	referenceNumberScheme: 'RF',
	bankName: 'ABN AMRO',
	bankAccountAlias: 'Daily spending',
};
const sentRow = (id: string, row: Partial<EnableBankingTransaction>): EnableBankingTransaction => ({
	providerTransactionId: id,
	amount: '1.00',
	currency: 'EUR',
	creditDebitIndicator: 'DBIT',
	status: 'BOOK',
	...row,
});

const ownerWith = (...transactions: TestBankTransactionInput[]) =>
	createOwner({bankData: [{accounts: [{transactions}]}]});

async function list(agent: TestAgent, query: object = {}): Promise<BankTransactionsResponse> {
	return (await agent.get(LIST).query(query).expect(200)).body as BankTransactionsResponse;
}
const idsOf = ({transactions}: BankTransactionsResponse) => transactions.map(({id}) => id);

describe('Bank transactions', () => {
	afterEach(() => jest.restoreAllMocks());

	it('lists owner-scoped transactions with safe source metadata', async () => {
		const categorize = jest.spyOn(getApp().get(ClaudeBankTransactionCategorizationProvider), 'categorize');
		const {
			agent,
			bankAccounts,
			idsOf: sentIds,
		} = await connectSyncedBank(await mockBankProvider(), [
			{
				name: 'Main account',
				alias: 'Daily spending',
				sent: [
					SENT_COFFEE,
					sentRow('groceries', {bookingDate: '2026-08-25', description: 'Groceries'}),
					sentRow('salary', {bookingDate: '2026-08-20', description: 'Salary', creditDebitIndicator: 'CRDT'}),
				],
			},
			{
				name: 'Savings account',
				details: 'Joint savings',
				cashAccountType: 'SVGS',
				sent: [
					sentRow('transfer', {
						bookingDate: '2026-08-10',
						description: 'Transfer',
						creditDebitIndicator: 'CRDT',
					}),
				],
			},
		]);
		const imported = await storeBankData(agent, {
			statementFiles: true,
			accounts: [
				{
					name: 'Example imported',
					bankName: ' Example  Bank ',
					transactions: [bankRow('2026-08-01', '-2.00', {description: 'Example Shop'})],
				},
			],
		});
		const [main, savings] = bankAccounts;

		const response = await list(agent);

		expect(response.total).toBe(5);
		expect(categorize).not.toHaveBeenCalled();
		expect(response.transactions.map(({description}) => description)).toEqual([
			'Groceries',
			'Coffee shop',
			'Salary',
			'Transfer',
			'Example Shop',
		]);
		const coffee = response.transactions[1];
		expect(coffee).toMatchObject({
			...SHOWN_COFFEE,
			id: (await sentIds(0))[0],
			category: null,
			categoryStatus: 'PENDING',
			categorySource: null,
			categoryConfidence: null,
			bankAccountId: main.id,
			bankCountry: 'NL',
			bankAccountName: 'Main account',
		});
		expect(response.transactions[3]).toMatchObject({
			bankAccountId: savings.id,
			bankAccountName: 'Savings account',
			bankAccountAlias: null,
			bankAccountDetails: 'Joint savings',
			bankAccountType: 'SVGS',
		});
		expect(response.transactions[4]).toMatchObject({
			bankAccountId: imported.bankAccounts[0].id,
			bankName: 'Example Bank',
			bankAccountName: 'Example imported',
		});
		const serializedResponse = JSON.stringify(response);
		for (const secret of [
			SENT_COFFEE.providerTransactionId!,
			SENT_COFFEE.entryReference!,
			main.identificationHash,
			main.providerAccountId,
		])
			expect(serializedResponse).not.toContain(secret);
		for (const field of ['stableIdentityKey', 'bankTransactionCode', 'bankTransactionSubCode'])
			expect(coffee).not.toHaveProperty(field);
	});

	it('uses default pagination and preserves the full total across pages', async () => {
		const {agent} = await ownerWith(
			COFFEE,
			GROCERIES,
			SALARY,
			TRANSFER,
			...Array.from({length: 8}, (_, index) =>
				bankRow('2026-08-01', '1.00', {description: `Default pagination transaction ${index}`}),
			),
		);

		const firstPage = await list(agent);

		expect(firstPage.total).toBe(12);
		expect(firstPage.transactions).toHaveLength(10);
		expect(firstPage.transactions[0]).toMatchObject({description: 'Groceries', date: '2026-08-25'});

		const nextPage = await list(agent, {'pagination[pageIndex]': '1'});
		expect(nextPage.total).toBe(12);
		expect(nextPage.transactions.map(({date}) => date)).toEqual(['2026-08-01', '2026-08-01']);
		expect(new Set([...idsOf(firstPage), ...idsOf(nextPage)]).size).toBe(12);
	});

	it('sorts a page by amount or date', async () => {
		const {agent} = await ownerWith(COFFEE, GROCERIES, SALARY, TRANSFER);
		const page = {'pagination[pageIndex]': '0', 'pagination[pageSize]': '10', 'sort[order]': 'ASC'};

		const byAmount = await list(agent, {...page, 'sort[by]': 'amount'});
		expect(byAmount.total).toBe(4);
		expect(byAmount.transactions).toHaveLength(4);
		expect(byAmount.transactions[0].amount).toBe('-30.00000000');

		const byDate = await list(agent, {...page, 'sort[by]': 'date'});
		expect(byDate.transactions[0].date).toBe('2026-08-10');
	});

	it('lists the transactions of one day newest stored first', async () => {
		const {agent} = await createOwner();
		const stored: string[] = [];
		for (let index = 0; index < 6; index++) {
			const {bankAccounts} = await storeBankData(agent, {
				accounts: [{transactions: [bankRow('2026-08-02', '-1.00')]}],
			});
			stored.push(bankAccounts[0].transactionIds[0]);
		}

		expect(idsOf(await list(agent))).toEqual(stored.reverse());
	});

	it('sorts mixed currencies by normalized amount before pagination', async () => {
		const {agent, bankData} = await ownerWith(
			bankRow('2026-08-01', '100.00', {currency: 'RON', instructedAmount: '20.00', instructedCurrency: 'EUR'}),
			bankRow('2026-08-01', '30.00'),
			bankRow('2026-08-01', '1.00', {currency: 'USD'}),
		);
		const [ron, eur, unconvertedUsd] = bankData[0].bankAccounts[0].transactionIds;
		const page = {'pagination[pageIndex]': '0', 'pagination[pageSize]': '10', 'sort[by]': 'amount'};

		expect(idsOf(await list(agent, {...page, 'sort[order]': 'ASC'}))).toEqual([ron, eur, unconvertedUsd]);
		expect(idsOf(await list(agent, {...page, 'sort[order]': 'DESC'}))).toEqual([eur, ron, unconvertedUsd]);
	});

	it('supports category and source sorting', async () => {
		const {agent} = await createOwner({
			bankData: [
				{
					bankName: 'ABN AMRO',
					accounts: [
						{
							transactions: [
								{...COFFEE, category: 'GROCERIES'},
								{...GROCERIES, category: 'SHOPPING'},
								SALARY,
								TRANSFER,
							],
						},
					],
				},
				{
					bankName: 'ING',
					accounts: [{transactions: [bankRow('2026-08-27', '1.00', {category: null})]}],
				},
			],
		});
		const sorted = async (by: string, order: string) =>
			(await list(agent, {'sort[by]': by, 'sort[order]': order})).transactions;
		const categories = (rows: BankTransaction[]) => rows.slice(0, 2).map(({category}) => category);

		expect(categories(await sorted('category', 'ASC'))).toEqual(['GROCERIES', 'SHOPPING']);
		expect(categories(await sorted('category', 'DESC'))).toEqual(['SHOPPING', 'GROCERIES']);

		const byBank = await sorted('source', 'ASC');
		expect(byBank[0].bankName).toBe('ABN AMRO');
		expect(byBank.at(-1)?.bankName).toBe('ING');
		expect((await sorted('source', 'DESC'))[0].bankName).toBe('ING');
	});

	it('does not expose another account’s transactions or details', async () => {
		const {bankData} = await ownerWith(COFFEE);
		const {agent: other} = await createOwner();

		expect(await list(other)).toEqual({transactions: [], total: 0});
		await other
			.get(`${LIST}/${bankData[0].bankAccounts[0].transactionIds[0]}`)
			.expect(404, refusal(404, 'transaction_not_found'));
	});

	it('validates transaction IDs and returns not found for missing transactions', async () => {
		const {agent} = await createOwner();

		await agent.get(`${LIST}/not-a-uuid`).expect(400);
		await agent.get(`${LIST}/${randomUUID()}`).expect(404, refusal(404, 'transaction_not_found'));
	});

	it('returns safe transaction details for the owner', async () => {
		const {
			agent,
			bankAccount,
			idsOf: sentIds,
		} = await connectSyncedBank(await mockBankProvider(), [
			{
				alias: 'Daily spending',
				sent: [SENT_COFFEE, sentRow('value-dated', {valueDate: '2026-08-14'})],
			},
		]);
		const [coffee, valueDated] = await sentIds(0);

		const {body} = await agent.get(`${LIST}/${coffee}`).expect(200);

		expect(body).toMatchObject({
			...SHOWN_COFFEE,
			id: coffee,
			description: 'Coffee shop',
			displayDescription: 'Coffee shop',
			counterpartyName: 'Cafe',
			remittanceInformation: 'Morning coffee',
			bankAccountId: bankAccount.id,
		});
		for (const secret of [SENT_COFFEE.providerTransactionId!, SENT_COFFEE.entryReference!])
			expect(JSON.stringify(body)).not.toContain(secret);
		for (const field of ['bankTransactionCode', 'bankTransactionSubCode']) expect(body).not.toHaveProperty(field);

		expect((await agent.get(`${LIST}/${valueDated}`).expect(200)).body).toMatchObject({
			id: valueDated,
			date: '2026-08-14',
			transactionDate: null,
			bookingDate: null,
			valueDate: '2026-08-14',
		});
	});

	it('allows verified owners to correct categories without exposing audit fields', async () => {
		const {agent, bankData} = await ownerWith(COFFEE);
		const {agent: other} = await createOwner();
		const [id] = bankData[0].bankAccounts[0].transactionIds;
		const path = `${LIST}/${id}/category`;

		await other.patch(path).send({category: 'GROCERIES'}).expect(404, refusal(404, 'transaction_not_found'));
		await agent.patch(path).send({category: 'NOT_A_CATEGORY'}).expect(400);

		const response = await agent.patch(path).send({category: 'GROCERIES'}).expect(200);

		expect(response.body).toMatchObject({
			id,
			category: 'GROCERIES',
			categoryStatus: 'COMPLETED',
			categorySource: 'MANUAL',
			categoryConfidence: null,
		});
		for (const field of [
			'categoryInputHash',
			'categoryAppliedInputHash',
			'categoryProvider',
			'categoryModel',
			'categoryPromptVersion',
			'categoryLastError',
		]) {
			expect(response.body).not.toHaveProperty(field);
		}

		const persisted = await bankingRepositories().transactionRows.findOneByOrFail({id});
		expect(persisted).toMatchObject({
			category: 'GROCERIES',
			categoryStatus: 'COMPLETED',
			categorySource: 'MANUAL',
			categoryConfidence: null,
			categoryAppliedInputHash: expect.any(String),
			categoryProvider: null,
			categoryModel: null,
			categoryPromptVersion: null,
			categoryLastError: null,
		});
	});
});
