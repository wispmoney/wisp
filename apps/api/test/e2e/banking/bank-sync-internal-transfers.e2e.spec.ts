import {jest} from '@jest/globals';
import {In} from 'typeorm';

import {
	BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
	BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES,
	BANK_TRANSACTION_FINANCIAL_EVENT_TYPES,
} from '@modules/banking/bank-transaction-financial-event';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {
	BankProvider,
	connectBank,
	enableBankProviderHttpE2e,
	mockBankProvider,
	synchronizeDue,
	synchronizeProviderRows,
} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions} from '../../utils/banking-utils';
import {storeBankData} from '../../utils/owner';

enableBankProviderHttpE2e();

describe('Own transfers and currency exchanges in a bank sync', () => {
	let provider: BankProvider;
	let transactionRows: BankingRepositories['transactionRows'];

	beforeAll(() => {
		({transactionRows} = bankingRepositories());
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	it('classifies currency exchange legs at any bank as internal non-category events and remains idempotent', async () => {
		const {agent, connection, bankAccounts} = await connectBank(provider, {
			bankName: 'Synthetic Bank',
			accounts: [{currency: 'EUR'}, {currency: 'GBP'}],
		});
		const bankAccountId = In(bankAccounts.map(({id}) => id));
		const sourceLeg: EnableBankingTransaction = {
			providerTransactionId: 'provider-currency-exchange-source',
			entryReference: 'entry-currency-exchange-source',
			amount: '10.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-20',
			valueDate: '2026-08-20',
			description: 'Exchanged to GBP',
			counterpartyName: undefined,
			remittanceInformation: undefined,
		};
		const targetLeg: EnableBankingTransaction = {
			providerTransactionId: 'provider-currency-exchange-target',
			entryReference: 'entry-currency-exchange-target',
			amount: '8.50',
			currency: 'GBP',
			creditDebitIndicator: 'CRDT',
			status: 'BOOK',
			bookingDate: '2026-08-20',
			valueDate: '2026-08-20',
			description: 'Exchanged to GBP',
			counterpartyName: undefined,
			remittanceInformation: undefined,
		};
		const ordinaryPayment: EnableBankingTransaction = {
			providerTransactionId: 'provider-currency-exchange-card-payment',
			entryReference: 'entry-currency-exchange-card-payment',
			amount: '3.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-19',
			valueDate: '2026-08-19',
			description: 'Card payment',
			bankTransactionCode: 'PMNT',
			bankTransactionSubCode: 'CARD',
			exchangeRate: '1.12',
			exchangeRateUnitCurrency: 'USD',
		};

		const lookalikeCredit: EnableBankingTransaction = {
			providerTransactionId: 'provider-currency-exchange-lookalike',
			entryReference: 'entry-currency-exchange-lookalike',
			amount: '25.00',
			currency: 'EUR',
			creditDebitIndicator: 'CRDT',
			status: 'BOOK',
			bookingDate: '2026-08-21',
			valueDate: '2026-08-21',
			description: 'Exchanged to EUR',
			counterpartyName: 'Example Sender',
			remittanceInformation: 'Exchanged to EUR',
		};

		provider.getAccountTransactions.mockImplementation(async (accountId) =>
			fetchedTransactions(
				accountId === bankAccounts[0].providerAccountId
					? [sourceLeg, ordinaryPayment, lookalikeCredit]
					: [targetLeg],
			),
		);

		const firstResponse = await synchronizeDue(connection.id);
		expect(firstResponse).toEqual(
			expect.objectContaining({
				status: 'SUCCEEDED',
				transactionsFetched: 4,
				transactionsAdded: 4,
			}),
		);

		const persisted = await transactionRows.find({
			where: [
				{bankAccountId, providerTransactionId: sourceLeg.providerTransactionId},
				{bankAccountId, providerTransactionId: targetLeg.providerTransactionId},
				{bankAccountId, providerTransactionId: ordinaryPayment.providerTransactionId},
			],
		});
		const exchangeRows = persisted.filter(
			({providerTransactionId}) =>
				providerTransactionId === sourceLeg.providerTransactionId ||
				providerTransactionId === targetLeg.providerTransactionId,
		);
		expect(exchangeRows).toHaveLength(2);
		expect(exchangeRows).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					providerTransactionId: sourceLeg.providerTransactionId,
					amount: '-10.00000000',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
					financialEventSource: BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES.RULE,
					financialEventRuleVersion: BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
					category: null,
					categoryStatus: 'NOT_APPLICABLE',
					categoryInputHash: expect.any(String),
				}),
				expect.objectContaining({
					providerTransactionId: targetLeg.providerTransactionId,
					amount: '8.50000000',
					currency: 'GBP',
					creditDebitIndicator: 'CRDT',
					financialEventType: 'CURRENCY_EXCHANGE',
					categoryStatus: 'NOT_APPLICABLE',
				}),
			]),
		);
		expect(
			persisted.find(
				({providerTransactionId}) => providerTransactionId === ordinaryPayment.providerTransactionId,
			),
		).toMatchObject({
			financialEventType: null,
			financialEventSource: null,
			categoryStatus: 'SKIPPED',
			categoryInputHash: expect.any(String),
			currencyExchangeCounterpartId: null,
		});

		expect(
			await transactionRows.findOneByOrFail({
				bankAccountId,
				providerTransactionId: lookalikeCredit.providerTransactionId,
			}),
		).toMatchObject({financialEventType: null, categoryStatus: 'SKIPPED', currencyExchangeCounterpartId: null});

		const storedSource = exchangeRows.find(({currency}) => currency === 'EUR')!;
		const storedTarget = exchangeRows.find(({currency}) => currency === 'GBP')!;
		expect(storedSource.currencyExchangeCounterpartId).toBe(storedTarget.id);
		expect(storedTarget.currencyExchangeCounterpartId).toBe(storedSource.id);
		const detailResponse = await agent.get(`/bank-transactions/${storedSource.id}`).expect(200);
		const internalExchange = {
			financialEventType: 'CURRENCY_EXCHANGE',
			financialEventSource: 'RULE',
			financialEventRuleVersion: BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
			cashFlowTreatment: 'INTERNAL',
		};
		expect(detailResponse.body).toMatchObject(internalExchange);
		const summaries = (await agent.get(`/bank-connections/${connection.id}/transactions`).expect(200)).body
			.transactions as Array<{id: string}>;
		expect(summaries.find(({id}) => id === storedTarget.id)).toMatchObject(internalExchange);
		const categorized = await agent
			.patch(`/bank-transactions/${storedSource.id}/category`)
			.send({category: 'SHOPPING'})
			.expect(200);
		expect(categorized.body).toMatchObject({
			...internalExchange,
			category: 'SHOPPING',
			categorySource: 'MANUAL',
		});
		expect(detailResponse.body.currencyExchangeCounterpart).toEqual({
			id: storedTarget.id,
			bankAccountId: storedTarget.bankAccountId,
			bankName: 'Synthetic Bank',
			bankAccountName: expect.any(String),
			bankAccountAlias: null,
			bankAccountDetails: null,
			bankAccountType: null,
			amount: '8.50000000',
			currency: 'GBP',
			bookingDate: '2026-08-20',
		});
		const listResponse = await agent
			.get('/bank-transactions')
			.query({'filter[financialEventTypes][]': 'CURRENCY_EXCHANGE'})
			.expect(200);
		expect(listResponse.body.transactions).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					id: storedTarget.id,
					currencyExchangeCounterpart: expect.objectContaining({id: storedSource.id, currency: 'EUR'}),
				}),
			]),
		);

		const secondResponse = await synchronizeDue(connection.id);
		expect(secondResponse).toEqual(
			expect.objectContaining({
				status: 'SUCCEEDED',
				transactionsFetched: 4,
				transactionsAdded: 0,
			}),
		);
		expect(
			await transactionRows.count({
				where: [
					{bankAccountId, providerTransactionId: sourceLeg.providerTransactionId},
					{bankAccountId, providerTransactionId: targetLeg.providerTransactionId},
				],
			}),
		).toBe(2);
	});

	it('links own-transfer legs after synchronization and unlinks them when a connection is removed', async () => {
		const revolutIban = 'GB82WEST12345698765432';
		const {
			agent,
			owner,
			connection: abnConnection,
			bankAccount: abnAccount,
		} = await connectBank(provider, {
			accounts: [{name: 'Jane Example'}],
		});
		const revolut = await storeBankData(owner.agent, {
			bankName: 'Revolut',
			accounts: [
				{
					iban: revolutIban,
					name: 'Jane Example',
					transactions: [
						{amount: '250.00', bookingDate: '2026-08-21', description: 'Payment from Jane Example'},
					],
				},
			],
		});
		const [revolutLegId] = revolut.bankAccounts[0].transactionIds;
		const abnLeg: EnableBankingTransaction = {
			providerTransactionId: 'own-transfer-abn-leg',
			entryReference: 'entry-own-transfer-abn-leg',
			amount: '250.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-20',
			valueDate: '2026-08-20',
			description: 'Online banking transfer',
			counterpartyIban: revolutIban,
		};
		const unrelatedPayment: EnableBankingTransaction = {
			...abnLeg,
			providerTransactionId: 'own-transfer-abn-unrelated',
			entryReference: 'entry-own-transfer-abn-unrelated',
			counterpartyIban: 'NL91ABNA0417164300',
		};

		provider.getAccountTransactions.mockResolvedValueOnce(fetchedTransactions([abnLeg, unrelatedPayment]));
		await expect(synchronizeDue(abnConnection.id)).resolves.toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 2,
		});

		const storedAbnLeg = await transactionRows.findOneByOrFail({
			bankAccountId: abnAccount.id,
			providerTransactionId: abnLeg.providerTransactionId,
		});
		expect(storedAbnLeg).toMatchObject({
			counterpartyIban: revolutIban,
			ownTransferEvidence: 'IBAN',
			ownTransferCounterpartId: revolutLegId,
		});
		expect(await transactionRows.findOneByOrFail({id: revolutLegId})).toMatchObject({
			ownTransferEvidence: 'IBAN',
			ownTransferCounterpartId: storedAbnLeg.id,
		});
		expect(
			await transactionRows.findOneByOrFail({
				bankAccountId: abnAccount.id,
				providerTransactionId: unrelatedPayment.providerTransactionId,
			}),
		).toMatchObject({ownTransferEvidence: null, ownTransferCounterpartId: null});

		await agent
			.patch(`/bank-transactions/${storedAbnLeg.id}/own-transfer`)
			.send({override: 'UNMARKED'})
			.expect(200);
		provider.getAccountTransactions.mockResolvedValueOnce(fetchedTransactions([abnLeg, unrelatedPayment]));
		await expect(synchronizeDue(abnConnection.id)).resolves.toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 0,
		});
		expect(await transactionRows.findOneByOrFail({id: storedAbnLeg.id})).toMatchObject({
			ownTransferOverride: 'UNMARKED',
			ownTransferEvidence: null,
			ownTransferCounterpartId: null,
		});
		await agent.patch(`/bank-transactions/${storedAbnLeg.id}/own-transfer`).send({override: null}).expect(200);
		expect(await transactionRows.findOneByOrFail({id: storedAbnLeg.id})).toMatchObject({
			ownTransferEvidence: 'IBAN',
			ownTransferCounterpartId: revolutLegId,
		});

		await agent.delete(`/bank-connections/${revolut.connectionId}`).send({confirmation: 'DELETE'}).expect(204);

		expect(await transactionRows.findOneByOrFail({id: storedAbnLeg.id})).toMatchObject({
			ownTransferEvidence: null,
			ownTransferCounterpartId: null,
		});
	});

	it('recognizes own transfers from the account holder name at any bank', async () => {
		const holderName = 'Example Account Holder';
		const {agent, connection, bankAccounts} = await connectBank(provider, {
			bankName: 'Example Bank',
			accounts: [{name: holderName}],
		});
		const wallet = await storeBankData(agent, {
			bankName: 'Example Wallet',
			accounts: [
				{
					name: 'EXAMPLE ACCOUNT HOLDER',
					transactions: [{amount: '80.00', bookingDate: '2026-08-21', counterpartyName: holderName}],
				},
			],
		});
		const [walletLegId] = wallet.bankAccounts[0].transactionIds;
		const row = (entry: string, direction: string, amount: string, fields: Record<string, unknown>) => ({
			entry_reference: entry,
			transaction_amount: {amount, currency: 'EUR'},
			credit_debit_indicator: direction,
			status: 'BOOK',
			booking_date: '2026-08-20',
			...fields,
		});
		const rows = [
			row('to-connected-account', 'DBIT', '80.00', {
				creditor: {name: holderName},
				bank_transaction_code: {code: 'ICDT'},
			}),
			row('to-unconnected-account', 'DBIT', '30.00', {creditor: {name: 'example account holder'}}),
			row('transfer-wording', 'DBIT', '12.00', {remittance_information: [`To ${holderName}`]}),
			row('sepa-name-field', 'CRDT', '7.00', {
				remittance_information: [
					`SEPA Overboeking IBAN: DE89370400440532013000 BIC: TESTDEFF Naam: ${holderName} Omschrijving: x`,
				],
			}),
			row('card-payment', 'DBIT', '5.00', {
				creditor: {name: holderName},
				bank_transaction_code: {code: 'CCRD'},
			}),
			row('holder-own-side', 'DBIT', '4.00', {debtor: {name: holderName}}),
		];

		expect(await synchronizeProviderRows(provider, connection.id, rows)).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: rows.length,
		});
		const stored = await transactionRows.find({
			where: {bankAccountId: bankAccounts[0].id},
			order: {entryReference: 'ASC'},
		});
		const legId = (entry: string) => stored.find(({entryReference}) => entryReference === entry)?.id;
		expect(
			stored.map(({entryReference, ownTransferEvidence, ownTransferCounterpartId}) => ({
				entryReference,
				ownTransferEvidence,
				ownTransferCounterpartId,
			})),
		).toEqual([
			{entryReference: 'card-payment', ownTransferEvidence: null, ownTransferCounterpartId: null},
			{entryReference: 'holder-own-side', ownTransferEvidence: null, ownTransferCounterpartId: null},
			{entryReference: 'sepa-name-field', ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
			{
				entryReference: 'to-connected-account',
				ownTransferEvidence: 'NAME',
				ownTransferCounterpartId: walletLegId,
			},
			{entryReference: 'to-unconnected-account', ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
			{entryReference: 'transfer-wording', ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
		]);
		expect(await transactionRows.findOneByOrFail({id: walletLegId})).toMatchObject({
			ownTransferEvidence: 'NAME',
			ownTransferCounterpartId: legId('to-connected-account'),
		});

		const response = await agent
			.get('/bank-transactions')
			.query({'filter[bankAccountIds][]': bankAccounts[0].id})
			.expect(200);
		const treatments = Object.fromEntries(
			response.body.transactions.map(({id, cashFlowTreatment}: {id: string; cashFlowTreatment: string}) => [
				stored.find((transaction) => transaction.id === id)?.entryReference,
				cashFlowTreatment,
			]),
		);
		expect(treatments).toEqual({
			'card-payment': 'EXPENSE',
			'holder-own-side': 'EXPENSE',
			'sepa-name-field': 'INTERNAL',
			'to-connected-account': 'INTERNAL',
			'to-unconnected-account': 'INTERNAL',
			'transfer-wording': 'INTERNAL',
		});
	});
});
