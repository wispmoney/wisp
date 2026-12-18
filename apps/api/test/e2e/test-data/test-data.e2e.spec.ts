import {INestApplication} from '@nestjs/common';
import type {
	BankConnection,
	BankTransactionsResponse,
	TestBankDataRequest,
	TestBankDataResponse,
} from '@wisp/contracts';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

const HOLDER = 'Jane Example';
const SAVINGS_IBAN = 'NL91ABNA0417164300';

describe('Test-mode bank data', () => {
	let app: INestApplication;

	beforeAll(() => {
		app = getApp();
	});

	it('creates a connection, its accounts and their transactions for the caller only, with bank-sync labels', async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const bystander = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const body: TestBankDataRequest = {
			accounts: [
				{
					name: HOLDER,
					transactions: [
						{amount: '-200.00', bookingDate: '2026-08-24', counterpartyIban: SAVINGS_IBAN},
						{amount: '-12.50', bookingDate: '2026-08-25', pending: true, description: 'Example Shop'},
					],
				},
				{
					name: HOLDER,
					iban: SAVINGS_IBAN,
					transactions: [{amount: '200.00', bookingDate: '2026-08-24', counterpartyName: HOLDER}],
				},
				{},
			],
		};

		const created = await caller.agent.post('/test-data/bank-connections').send(body).expect(201);
		const data = created.body as TestBankDataResponse;

		const connections = (await caller.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		expect(connections).toEqual([
			expect.objectContaining({
				id: data.connectionId,
				status: 'AUTHORIZED',
				baseCurrency: 'EUR',
				bankAccounts: data.bankAccounts.map(({id}) => expect.objectContaining({id, currency: 'EUR'})),
			}),
		]);
		expect(data.bankAccounts.map(({transactionIds}) => transactionIds.length)).toEqual([2, 1, 0]);

		const [[transferOut, pending], [transferIn]] = data.bankAccounts.map(({transactionIds}) => transactionIds);
		const rows = ((await caller.agent.get('/bank-transactions').expect(200)).body as BankTransactionsResponse)
			.transactions;
		const byId = new Map(rows.map((row) => [row.id, row]));
		expect(rows).toHaveLength(3);
		expect(byId.get(transferOut)).toMatchObject({
			amount: '-200.00000000',
			currency: 'EUR',
			amountInBaseCurrency: '-200.00',
			bookingDate: '2026-08-24',
			transactionStatus: 'BOOK',
			transactionType: 'OTHER',
			creditDebitIndicator: 'DBIT',
			ownTransfer: {evidence: 'IBAN', counterpart: expect.objectContaining({id: transferIn})},
		});
		expect(byId.get(transferIn)).toMatchObject({creditDebitIndicator: 'CRDT', counterpartyName: HOLDER});
		expect(byId.get(pending)).toMatchObject({
			transactionStatus: 'PDNG',
			description: 'Example Shop',
			ownTransfer: null,
		});

		expect((await bystander.agent.get('/bank-connections').expect(200)).body).toEqual([]);
		expect((await bystander.agent.get('/bank-transactions').expect(200)).body).toMatchObject({
			transactions: [],
			total: 0,
		});
	});
});
