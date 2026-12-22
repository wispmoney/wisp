import {jest} from '@jest/globals';
import {DataSource} from 'typeorm';

import {BankTransactionFxRate} from '@modules/banking/amount-conversion/bank-transaction-fx-rate.entity';

import {getApp} from '../../setup/e2e.setup';
import {BankProvider, connectBank, mockBankProvider} from '../../utils/bank-provider';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';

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
