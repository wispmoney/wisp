import {jest} from '@jest/globals';
import type {BankConnection} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {BankTransactionFxRate} from '@modules/banking/amount-conversion/bank-transaction-fx-rate.entity';
import {EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';
import type {EnableBankingBalance} from '@modules/banking/sync/enable-banking.types';

import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {
	BankProvider,
	bankSession,
	connectBank,
	connectThroughBank,
	connectionsOf,
	finishedSyncs,
	mockBankProvider,
	synchronizeDue,
} from '../../utils/bank-provider';
import {importFile} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';

enableFileImportE2e();

describe('Reading bank connections', () => {
	let provider: BankProvider;

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	it('does not expose one account owner’s connections to another account', async () => {
		const {agent, connection} = await connectBank(provider);
		const other = await createOwner();
		expect((await agent.get('/bank-connections').expect(200)).body).toMatchObject([{id: connection.id}]);
		expect((await other.agent.get('/bank-connections').expect(200)).body).toEqual([]);
	});

	it('lists connections newest first, each with its accounts in the order they came, their latest balances and its last successful sync', async () => {
		const owner = await createOwner();
		const balances = new Map<string, EnableBankingBalance[]>();
		const balance = (balanceType: string, amount: string) => ({balanceType, amount, currency: 'EUR'});
		provider.getAccountBalances.mockImplementation(async (accountId) => balances.get(accountId) ?? []);
		const oldAccount = (name: string) => ({
			uid: `account-${name}`,
			identificationHash: `hash-${name}`,
			name,
			currency: 'EUR',
		});
		balances.set('account-Old 1', [balance('AVAILABLE', '1.00'), balance('BOOKED', '2.00')]);
		await connectThroughBank(owner.agent, provider, bankSession('session-old', [oldAccount('Old 1')]));
		const [older] = await connectionsOf(owner.id, 'AUTHORIZED');
		await finishedSyncs(older.id);
		balances.set('account-Old 1', [balance('AVAILABLE', '20.00'), balance('BOOKED', '21.00')]);
		await connectThroughBank(
			owner.agent,
			provider,
			bankSession('session-old-again', [oldAccount('Old 1'), oldAccount('Old 2')]),
		);
		const [, lastSuccess] = await finishedSyncs(older.id, 2);
		const unreachable = new EnableBankingClientError('provider_unreachable');
		provider.getAccountTransactions.mockRejectedValue(unreachable);
		expect(await synchronizeDue(older.id)).toMatchObject({status: 'PARTIAL'});
		const newer = await connectBank(provider, {owner, bankName: 'Newer Bank', accounts: [{name: 'New 1'}]});
		balances.set(newer.bankAccount.providerAccountId, [balance('BOOKED', '10.00')]);
		expect(await synchronizeDue(newer.connection.id)).toMatchObject({status: 'PARTIAL'});
		const statement = camt053([
			{entries: [{amount: '3.00', indicator: 'DBIT', bookingDate: '2026-08-20', info: 'Example Shop'}]},
		]);
		const imported = await importFile(owner.agent, Buffer.from(statement));
		await owner.agent.delete(`/bank-imports/${imported.body.id}`).expect(204);

		const listed = (await owner.agent.get('/bank-connections').expect(200)).body as BankConnection[];

		expect(
			listed.map(({aspspName, lastSuccessfulSyncAt, bankAccounts}) => ({
				aspspName,
				lastSuccessfulSyncAt,
				accounts: bankAccounts.map(({name, latestBalances}) => ({
					name,
					balances: latestBalances.map(({balanceType, amount, isPrimary}) => [
						balanceType,
						amount,
						isPrimary,
					]),
				})),
			})),
		).toEqual([
			{aspspName: 'Imported files', lastSuccessfulSyncAt: null, accounts: []},
			{
				aspspName: 'Newer Bank',
				lastSuccessfulSyncAt: null,
				accounts: [{name: 'New 1', balances: [['BOOKED', '10.00000000', true]]}],
			},
			{
				aspspName: 'ABN AMRO',
				lastSuccessfulSyncAt: lastSuccess.finishedAt!.toISOString(),
				accounts: [
					{
						name: 'Old 1',
						balances: [
							['AVAILABLE', '20.00000000', true],
							['BOOKED', '21.00000000', false],
						],
					},
					{name: 'Old 2', balances: []},
				],
			},
		]);
		expect(listed[1].createdAt).toBe(newer.connection.createdAt.toISOString());
		for (const {bankAccounts} of listed)
			for (const account of bankAccounts) expect(account).not.toHaveProperty('bankConnection');
	});

	it('returns balances in the owner’s base currency from stored ECB rates', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{currency: 'EUR', balance: '123.45'},
						{currency: 'USD', balance: '-100.005'},
						{currency: 'GBP', balance: '-100'},
						{currency: 'CHF', balance: '50'},
						{currency: 'USD'},
					],
				},
			],
		});
		const [{connectionId, bankAccounts}] = bankData;
		const [euro, dollar, pound, franc, unknown] = bankAccounts;
		await getApp()
			.get(DataSource)
			.getRepository(BankTransactionFxRate)
			.save([
				{currency: 'USD', rateDate: '2026-09-01', rateToEur: '1.2', provider: 'ECB'},
				{currency: 'USD', rateDate: '2026-09-02', rateToEur: '1.25', provider: 'ECB'},
				{currency: 'USD', rateDate: '2999-01-01', rateToEur: '9', provider: 'ECB'},
				{currency: 'GBP', rateDate: '2026-09-01', rateToEur: '0.8', provider: 'ECB'},
				{currency: 'GBP', rateDate: '2026-09-03', rateToEur: '0.85', provider: 'ECB'},
			]);
		const balancesOf = async () => {
			const response = await agent.get('/bank-connections').expect(200);
			const listed = response.body.find(({id}: {id: string}) => id === connectionId);
			return {
				baseCurrency: listed.baseCurrency,
				accounts: Object.fromEntries(
					listed.bankAccounts.map(
						(bankAccount: {
							id: string;
							currentBalanceInBaseCurrency: string;
							baseCurrencyRateDate: string;
						}) => [
							bankAccount.id,
							[bankAccount.currentBalanceInBaseCurrency, bankAccount.baseCurrencyRateDate],
						],
					),
				),
			};
		};

		expect(await balancesOf()).toEqual({
			baseCurrency: null,
			accounts: {
				[euro.id]: [null, null],
				[dollar.id]: [null, null],
				[pound.id]: [null, null],
				[franc.id]: [null, null],
				[unknown.id]: [null, null],
			},
		});

		await agent.put('/reporting-currency').send({currency: 'EUR'}).expect(200);
		expect(await balancesOf()).toEqual({
			baseCurrency: 'EUR',
			accounts: {
				[euro.id]: ['123.45', null],
				[dollar.id]: ['-80.00', '2026-09-02'],
				[pound.id]: ['-117.65', '2026-09-03'],
				[franc.id]: [null, null],
				[unknown.id]: [null, null],
			},
		});

		await agent.put('/reporting-currency').send({currency: 'USD'}).expect(200);
		expect(await balancesOf()).toEqual({
			baseCurrency: 'USD',
			accounts: {
				[euro.id]: ['154.31', '2026-09-02'],
				[dollar.id]: ['-100.01', null],
				[pound.id]: ['-150.00', '2026-09-01'],
				[franc.id]: [null, null],
				[unknown.id]: [null, null],
			},
		});
	});

	it('enforces ownership and UUID validation for transaction reads', async () => {
		const {agent, connection} = await connectBank(provider);
		const transactionPath = `/bank-connections/${connection.id}/transactions`;

		const other = await createOwner();
		await other.agent.get(transactionPath).expect(404, refusal(404, 'connection_not_found'));
		await agent.get('/bank-connections/not-a-uuid/transactions').expect(400);
	});

	it.each([
		{limit: '1', status: 200},
		{limit: '100', status: 200},
		{limit: '10oops', status: 400},
		{limit: '0', status: 400},
		{limit: '101', status: 400},
	])('answers a transaction limit of $limit with $status', async ({limit, status}) => {
		const {agent, connection} = await connectBank(provider);

		await agent.get(`/bank-connections/${connection.id}/transactions`).query({limit}).expect(status);
	});

	it('uses the default transaction limit when omitted', async () => {
		const {agent, connection} = await connectBank(provider, {
			accounts: [
				{
					transactions: Array.from({length: 26}, (_, index) => ({
						amount: '-1.00',
						bookingDate: '2026-08-20',
						description: `Default limit transaction ${index}`,
					})),
				},
			],
		});

		const response = await agent.get(`/bank-connections/${connection.id}/transactions`).expect(200);

		expect(response.body.total).toBe(26);
		expect(response.body.transactions).toHaveLength(25);
	});
});
