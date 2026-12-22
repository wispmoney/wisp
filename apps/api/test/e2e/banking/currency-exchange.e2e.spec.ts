import type {BankImportSummary, TestBankAccountInput, TestBankTransactionInput} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {
	BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE,
	RECOMPUTE_OWN_TRANSFERS_JOB,
} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion-queue.constants';
import {
	BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
	BANK_TRANSACTION_FINANCIAL_EVENT_TYPES,
} from '@modules/banking/bank-transaction-financial-event';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {BankProvider, connectBank, mockBankProvider, synchronizeDue} from '../../utils/bank-provider';
import {bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions} from '../../utils/banking-utils';
import {importFile} from '../../utils/import-utils';
import {runJob} from '../../utils/job-utils';
import {createOwner, storeBankData} from '../../utils/owner';

enableFileImportE2e();

type Row = Partial<TestBankTransactionInput>;

const DAY = '2026-01-10';
const MARKED = {description: 'Exchanged to USD'};
const CATEGORIZED = {category: 'SHOPPING', categoryStatus: 'COMPLETED', categorySource: 'AI'};
const NOT_AN_EXCHANGE = {financialEventType: null, currencyExchangeCounterpartId: null};
const exchangeWith = (counterpartId: string) => ({
	financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
	currencyExchangeCounterpartId: counterpartId,
});

const euroAccount = (row: Row, account: Partial<TestBankAccountInput> = {}): TestBankAccountInput => ({
	currency: 'EUR',
	transactions: [bankRow(DAY, '-10.00', row)],
	...account,
});
const dollarAccount = (row: Row, account: Partial<TestBankAccountInput> = {}): TestBankAccountInput => ({
	currency: 'USD',
	transactions: [bankRow(DAY, '12.00', row)],
	...account,
});

const stored = (id: string) => bankingRepositories().transactionRows.findOneByOrFail({id});

describe('Currency exchanges', () => {
	afterEach(() => jest.restoreAllMocks());

	async function legsAtOneBank(debit: Row, credit: Row) {
		const {bankData} = await createOwner({
			bankData: [{bankName: 'Synthetic Bank', accounts: [euroAccount(debit), dollarAccount(credit)]}],
		});
		return bankData[0].bankAccounts.map(({transactionIds}) => transactionIds[0]);
	}

	async function importLeg(agent: TestAgent, leg: 'debit' | 'credit', servicerBic: string) {
		const statement =
			leg === 'debit'
				? {iban: EXAMPLE_IBAN, currency: 'EUR', amount: '20.00', indicator: 'DBIT' as const}
				: {iban: OTHER_EXAMPLE_IBAN, currency: 'USD', amount: '900.00', indicator: 'CRDT' as const};
		const {iban, currency, amount, indicator} = statement;
		const file = camt053([
			{iban, currency, servicerBic, entries: [{amount, indicator, bookingDate: DAY, info: MARKED.description}]},
		]);
		const imported = (await importFile(agent, Buffer.from(file))).body as BankImportSummary;
		const {id} = await bankingRepositories().transactionRows.findOneByOrFail({importId: imported.id});
		return {importId: imported.id, id};
	}

	async function bankWithCurrencyAccounts(provider: BankProvider) {
		const {connection, bankAccounts} = await connectBank(provider, {
			accounts: [{currency: 'EUR'}, {currency: 'USD'}],
		});
		const leg = (
			id: string,
			amount: string,
			currency: string,
			creditDebitIndicator: 'DBIT' | 'CRDT',
			sent: Partial<EnableBankingTransaction>,
		): EnableBankingTransaction => ({
			providerTransactionId: `${id}-${connection.id}`,
			amount,
			currency,
			creditDebitIndicator,
			status: 'BOOK',
			bookingDate: DAY,
			valueDate: DAY,
			...sent,
		});
		return async (debit: Partial<EnableBankingTransaction>, credit: Partial<EnableBankingTransaction>) => {
			const sent = new Map([
				[bankAccounts[0].providerAccountId, leg('debit', '10.00', 'EUR', 'DBIT', debit)],
				[bankAccounts[1].providerAccountId, leg('credit', '12.00', 'USD', 'CRDT', credit)],
			]);
			provider.getAccountTransactions.mockImplementation(async (providerAccountId) =>
				fetchedTransactions([sent.get(providerAccountId)!]),
			);
			await synchronizeDue(connection.id);
			return Promise.all(
				bankAccounts.map(({id}) => bankingRepositories().transactionRows.findOneByOrFail({bankAccountId: id})),
			);
		};
	}

	it('recognizes the exchange description at any bank once both legs answer each other, and a later run writes nothing', async () => {
		const [debit, credit] = await legsAtOneBank(MARKED, MARKED);

		for (const [leg, counterpart] of [
			[debit, credit],
			[credit, debit],
		]) {
			expect(await stored(leg)).toMatchObject({
				...exchangeWith(counterpart),
				financialEventSource: 'RULE',
				financialEventRuleVersion: BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
				category: null,
				categorySource: null,
				categoryStatus: 'NOT_APPLICABLE',
			});
		}

		// PostgreSQL: every write to a row gives it a new `xmin`.
		const rowVersions = () =>
			bankingRepositories()
				.transactionRows.createQueryBuilder('row')
				.select(['row.id AS "id"', 'row.xmin::text AS "version"'])
				.whereInIds([debit, credit])
				.orderBy('row.id')
				.getRawMany();
		const before = await rowVersions();
		expect(before).toHaveLength(2);
		await runJob({queue: BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE, job: RECOMPUTE_OWN_TRANSFERS_JOB});
		expect(await rowVersions()).toEqual(before);
	});

	it.each([
		[
			'the ISO 20022 foreign exchange spot code',
			{description: 'Conversion', bankTransactionCode: 'SPOT'},
			{description: 'Conversion', bankTransactionCode: 'FORX-SPOT'},
		],
		[
			'the bank exchange word in the code label or proprietary code',
			{description: 'Conversion', bankTransactionDescription: 'Exchange'},
			{description: 'Conversion', bankTransactionCode: 'EXCHANGE'},
		],
	])('recognizes synced legs whose only marker is %s', async (_marker, debitSent, creditSent) => {
		const syncLegs = await bankWithCurrencyAccounts(await mockBankProvider());

		const [debit, credit] = await syncLegs(debitSent, creditSent);

		expect(debit).toMatchObject({...exchangeWith(credit.id), categoryStatus: 'NOT_APPLICABLE'});
		expect(credit).toMatchObject({...exchangeWith(debit.id), categoryStatus: 'NOT_APPLICABLE'});
	});

	it('does not read the exchange word inside remittance text or another code as a marker', async () => {
		const syncLegs = await bankWithCurrencyAccounts(await mockBankProvider());

		const legs = await syncLegs(
			{description: 'Book exchange club', bankTransactionDescription: 'Exchange'},
			{description: 'Exchange of keys', bankTransactionCode: 'CURRENCY_EXCHANGE'},
		);

		for (const leg of legs) expect(leg).toMatchObject({...NOT_AN_EXCHANGE, categoryStatus: 'PENDING'});
	});

	it.each<[string, Row, Row]>([
		[
			'a leg marked only by the exchange word when no other leg answers it',
			{description: 'Transfer', bankTransactionDescription: 'Transfer'},
			{description: 'Conversion', bankTransactionDescription: 'Exchange'},
		],
		['a marked leg that no other leg answers', {description: 'Card payment'}, MARKED],
		['an unmarked same-day pair in two currencies', {description: 'Transfer'}, {description: 'Transfer'}],
	])('keeps %s as spending and income with its category', async (_case, debitRow, creditRow) => {
		for (const leg of await legsAtOneBank(debitRow, creditRow))
			expect(await stored(leg)).toMatchObject({...NOT_AN_EXCHANGE, ...CATEGORIZED});
	});

	it('uses the same normalized description as exchange classification', async () => {
		const description = '  Exchanged\t to  usd\n';

		const [debit, credit] = await legsAtOneBank({description}, {description});

		expect(await stored(debit)).toMatchObject(exchangeWith(credit));
		expect(await stored(credit)).toMatchObject(exchangeWith(debit));
	});

	it('keeps a manual category on a leg that becomes an exchange', async () => {
		const bankName = 'Example Bank';
		const manual = {...MARKED, category: 'TRAVEL', categorySource: 'MANUAL'} as const;
		const {agent, bankData} = await createOwner({
			bankData: [{statementFiles: true, accounts: [euroAccount(manual, {bankName})]}],
		});
		const [debit] = bankData[0].bankAccounts[0].transactionIds;
		const chosen = {category: 'TRAVEL', categorySource: 'MANUAL', categoryStatus: 'COMPLETED'};
		expect(await stored(debit)).toMatchObject({...NOT_AN_EXCHANGE, ...chosen});

		const answer = await storeBankData(agent, {
			statementFiles: true,
			accounts: [dollarAccount(MARKED, {bankName})],
		});

		const [credit] = answer.bankAccounts[0].transactionIds;
		expect(await stored(debit)).toMatchObject({...exchangeWith(credit), ...chosen});
	});

	it('returns both legs to categorization, stamped with the reset time, when the bank corrects the marker of one', async () => {
		const syncLegs = await bankWithCurrencyAccounts(await mockBankProvider());
		const exchanged = await syncLegs(MARKED, MARKED);
		expect(exchanged[0]).toMatchObject(exchangeWith(exchanged[1].id));

		const corrected = await syncLegs({description: 'Corrected provider description'}, MARKED);

		for (const [index, leg] of corrected.entries()) {
			expect(leg).toMatchObject({
				...NOT_AN_EXCHANGE,
				id: exchanged[index].id,
				financialEventSource: null,
				financialEventRuleVersion: null,
				categoryStatus: 'PENDING',
			});
			expect(leg.categoryUpdatedAt!.getTime()).toBeGreaterThan(exchanged[index].categoryUpdatedAt!.getTime());
		}
	});

	it.each([
		['different banks', 'Example Bank A', 'Example Bank B'],
		['no recorded bank', undefined, undefined],
	])('leaves marked legs of imported accounts with %s spending and income', async (_case, debitBank, creditBank) => {
		const {bankData} = await createOwner({
			bankData: [
				{
					statementFiles: true,
					accounts: [
						euroAccount(MARKED, {bankName: debitBank}),
						dollarAccount(MARKED, {bankName: creditBank}),
					],
				},
			],
		});

		for (const {transactionIds} of bankData[0].bankAccounts)
			expect(await stored(transactionIds[0])).toMatchObject({...NOT_AN_EXCHANGE, ...CATEGORIZED});
	});

	it('leaves marked legs of imported accounts with different BICs, or a bank name and a BIC, spending and income', async () => {
		const {agent} = await createOwner();
		const debit = await importLeg(agent, 'debit', 'EXMPDEFF');
		const credit = await importLeg(agent, 'credit', 'ABNANL2A');
		const named = await storeBankData(agent, {
			statementFiles: true,
			accounts: [euroAccount(MARKED, {bankName: 'ABN AMRO'})],
		});

		for (const id of [debit.id, credit.id, named.bankAccounts[0].transactionIds[0]])
			expect(await stored(id)).toMatchObject(NOT_AN_EXCHANGE);
	});

	it('pairs the legs of imported accounts at one bank as the owner typed its name, in any case and spacing', async () => {
		const {bankData} = await createOwner({
			bankData: [
				{
					statementFiles: true,
					accounts: [euroAccount(MARKED, {bankName: '  ing '}), dollarAccount(MARKED, {bankName: 'ING'})],
				},
			],
		});
		const [debit, credit] = bankData[0].bankAccounts.map(({transactionIds}) => transactionIds[0]);

		expect(await stored(debit)).toMatchObject(exchangeWith(credit));
		expect(await stored(credit)).toMatchObject(exchangeWith(debit));
	});

	it('pairs the legs of imported accounts with the same BIC, and returns one to categorization when the other’s import is removed', async () => {
		const {agent} = await createOwner();
		const debit = await importLeg(agent, 'debit', 'EXMPDEFF');
		const credit = await importLeg(agent, 'credit', 'EXMPDEFF');
		expect(await stored(debit.id)).toMatchObject(exchangeWith(credit.id));
		expect(await stored(credit.id)).toMatchObject(exchangeWith(debit.id));

		await agent.delete(`/bank-imports/${credit.importId}`).expect(204);

		expect(await stored(debit.id)).toMatchObject({...NOT_AN_EXCHANGE, categoryStatus: 'PENDING'});
	});

	it('never answers one owner’s leg with another owner’s at the same bank', async () => {
		const bankName = 'Example Bank';
		const {bankData: debitData} = await createOwner({
			bankData: [{statementFiles: true, accounts: [euroAccount(MARKED, {bankName})]}],
		});
		const {bankData: creditData} = await createOwner({
			bankData: [{statementFiles: true, accounts: [dollarAccount(MARKED, {bankName})]}],
		});

		for (const {bankAccounts} of [...debitData, ...creditData])
			expect(await stored(bankAccounts[0].transactionIds[0])).toMatchObject({...NOT_AN_EXCHANGE, ...CATEGORIZED});
	});
});
