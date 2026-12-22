import {jest} from '@jest/globals';

import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {
	BankProvider,
	connectBank,
	enableBankProviderHttpE2e,
	mockBankProvider,
	sampleBalances,
	sampleTransactions,
	synchronizeDue,
	synchronizeProviderRows,
	synchronizeQueued,
} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions} from '../../utils/banking-utils';
import {storeBankData} from '../../utils/owner';

enableBankProviderHttpE2e();

describe('Transaction details from a bank sync', () => {
	let provider: BankProvider;
	let accountRows: BankingRepositories['accountRows'];
	let transactionRows: BankingRepositories['transactionRows'];
	let balanceRows: BankingRepositories['balanceRows'];

	beforeAll(() => {
		({accountRows, transactionRows, balanceRows} = bankingRepositories());
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	it('stores amounts already in the base currency when a sync saves them', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		const [euro, dollar] = sampleTransactions('same-currency-base-amount');
		const foreign = {...dollar, currency: 'USD', instructedAmount: undefined, instructedCurrency: undefined};
		expect(await synchronizeQueued(provider, connection.id, [euro, foreign])).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 2,
		});

		const rows = await transactionRows.findBy({bankAccountId: bankAccount.id});
		expect(rows.find(({currency}) => currency === 'EUR')).toMatchObject({
			amountInBaseCurrency: '-12.50',
			baseAmountMethod: 'SAME',
			baseAmountRateDate: null,
		});
		expect(rows.find(({currency}) => currency === 'USD')).toMatchObject({
			amountInBaseCurrency: null,
			baseAmountMethod: null,
		});
	});

	it('clears a stored base amount when a re-sync changes its conversion inputs', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		const [changing, unchanged] = sampleTransactions('conversion-input-change').map((transaction) => ({
			...transaction,
			currency: 'USD',
		}));
		const synchronize = (transactions: EnableBankingTransaction[]) =>
			synchronizeQueued(provider, connection.id, transactions);
		expect(await synchronize([changing, unchanged])).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 2});
		const converted = {
			amountInBaseCurrency: '-11.00',
			baseAmountMethod: 'INSTRUCTED' as const,
			baseAmountRateDate: null,
		};
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": conversion jobs are off in tests, so the amounts one stores are set here.
		await transactionRows.update({bankAccountId: bankAccount.id}, converted);

		const corrected = {...changing, instructedAmount: '13.00', instructedCurrency: 'EUR'};
		expect(await synchronize([corrected, unchanged])).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 0});

		const rows = await transactionRows.findBy({bankAccountId: bankAccount.id});
		expect(rows).toHaveLength(2);
		expect(rows.find(({entryReference}) => entryReference === changing.entryReference)).toMatchObject({
			instructedAmount: '13.00000000',
			instructedCurrency: 'EUR',
			amountInBaseCurrency: null,
			baseAmountMethod: null,
			baseAmountRateDate: null,
		});
		expect(rows.find(({entryReference}) => entryReference === unchanged.entryReference)).toMatchObject(converted);
	});

	it('writes converted amounts only to rows of the synced account, leaving another account’s to the conversion', async () => {
		const {owner, connection, bankAccount} = await connectBank(provider);
		const [incoming] = sampleTransactions('scoped-write');
		const other = await storeBankData(owner.agent, {
			bankName: 'Example Bank',
			accounts: [{transactions: [{amount: '-6.00', bookingDate: '2026-08-20'}]}],
		});
		const otherRow = {id: other.bankAccounts[0].transactionIds[0]};
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route converts every row it stores, so the unconverted one is set here.
		await transactionRows.update(otherRow.id, {amountInBaseCurrency: '-5.00', baseAmountMethod: null});
		const otherRowBefore = await transactionRows.findOneByOrFail({id: otherRow.id});
		await synchronizeQueued(provider, connection.id, [incoming]);

		expect(await transactionRows.findOneByOrFail({id: otherRow.id})).toEqual(otherRowBefore);
		expect(await transactionRows.findBy({bankAccountId: bankAccount.id})).toEqual([
			expect.objectContaining({amount: '-12.50000000', amountInBaseCurrency: '-12.50', baseAmountMethod: 'SAME'}),
		]);
	});

	it('normalizes incoming currency codes before persisting a sync', async () => {
		const {agent, connection, bankAccount} = await connectBank(provider);
		provider.getAccountBalances.mockResolvedValueOnce(
			sampleBalances().map((balance) => ({...balance, currency: ' eUr '})),
		);
		provider.getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([
				{
					...sampleTransactions('canonical-codes')[0],
					amount: '12.50',
					currency: ' eUr ',
					creditDebitIndicator: 'DBIT',
					balanceAfterCurrency: ' eUr ',
					instructedCurrency: ' uSd ',
					exchangeRateUnitCurrency: ' uSd ',
				},
			]),
		);

		expect(await synchronizeDue(connection.id)).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 1,
		});
		expect(await transactionRows.findOneByOrFail({bankAccountId: bankAccount.id})).toMatchObject({
			amount: '-12.50000000',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			balanceAfterCurrency: 'EUR',
			instructedCurrency: 'USD',
			exchangeRateUnitCurrency: 'USD',
		});
		const balances = await balanceRows.findBy({bankAccountId: bankAccount.id});
		expect(balances).toHaveLength(2);
		expect(balances.map(({currency}) => currency)).toEqual(['EUR', 'EUR']);
		const response = await agent
			.get('/bank-transactions')
			.query({
				'filter[bankAccountIds][]': bankAccount.id,
				'filter[cashFlows][]': 'SPENDING',
			})
			.expect(200);
		expect(response.body.total).toBe(1);
	});

	it('stores the counterparty only from the party the direction names, so debits without a payee keep their own merchants', async () => {
		const {agent, connection, bankAccount} = await connectBank(provider);
		const holder = {name: 'Example Account Holder'};
		const debit = (entry: string, amount: string, fields: Record<string, unknown>) => ({
			entry_reference: entry,
			transaction_amount: {amount, currency: 'EUR'},
			credit_debit_indicator: 'DBIT',
			status: 'BOOK',
			booking_date: '2026-08-20',
			debtor: holder,
			...fields,
		});
		const rows = [
			debit('holder-only-fee', '1.50', {
				bank_transaction_code: {code: 'FEES', description: 'Example account fee'},
			}),
			debit('holder-only-withdrawal', '40.00', {remittance_information: ['Example cash withdrawal']}),
			debit('holder-only-bare', '2.00', {}),
			// Enable Banking: banks may pad or lowercase the direction code.
			debit('named-payee', '9.00', {credit_debit_indicator: ' dbit ', creditor: {name: 'Example Shop'}}),
			{
				entry_reference: 'named-payer',
				transaction_amount: {amount: '25.00', currency: 'EUR'},
				credit_debit_indicator: 'Crdt ',
				status: 'BOOK',
				booking_date: '2026-08-20',
				creditor: holder,
				debtor: {name: 'Example Employer'},
			},
		];

		expect(await synchronizeProviderRows(provider, connection.id, rows)).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: rows.length,
		});
		const stored = await transactionRows.find({
			where: {bankAccountId: bankAccount.id},
			order: {entryReference: 'ASC'},
		});
		expect(
			stored.map(({entryReference, counterpartyName, description, displayDescription, merchantKey}) => ({
				entryReference,
				counterpartyName,
				description,
				displayDescription,
				merchantKey,
			})),
		).toEqual([
			{
				entryReference: 'holder-only-bare',
				counterpartyName: null,
				description: null,
				displayDescription: 'Transaction',
				merchantKey: null,
			},
			{
				entryReference: 'holder-only-fee',
				counterpartyName: null,
				description: 'Example account fee',
				displayDescription: 'Example account fee',
				merchantKey: 'EXPENSE:example account fee',
			},
			{
				entryReference: 'holder-only-withdrawal',
				counterpartyName: null,
				description: 'Example cash withdrawal',
				displayDescription: 'Example cash withdrawal',
				merchantKey: 'EXPENSE:example cash withdrawal',
			},
			{
				entryReference: 'named-payee',
				counterpartyName: 'Example Shop',
				description: null,
				displayDescription: 'Example Shop',
				merchantKey: 'EXPENSE:example shop',
			},
			{
				entryReference: 'named-payer',
				counterpartyName: 'Example Employer',
				description: null,
				displayDescription: 'Example Employer',
				merchantKey: 'INCOME:example employer',
			},
		]);
		const response = await agent
			.get('/bank-transactions')
			.query({'filter[bankAccountIds][]': bankAccount.id})
			.expect(200);
		expect(response.body.total).toBe(rows.length);
		expect(JSON.stringify(response.body)).not.toContain(holder.name);
	});

	it('synchronizes balances and transactions without exposing provider identifiers', async () => {
		const {agent, connection, bankAccount, sessionId} = await connectBank(provider);
		const balances = sampleBalances();
		const transactions = sampleTransactions('sync');
		const duplicateEntryReferenceDetails = {
			entryReference: transactions[0].entryReference,
			transactionDate: transactions[0].transactionDate,
			bookingDate: transactions[0].bookingDate,
			valueDate: transactions[0].valueDate,
			amount: transactions[0].amount,
			currency: transactions[0].currency,
			creditDebitIndicator: transactions[0].creditDebitIndicator,
			referenceNumber: 'reference-sync-1',
			referenceNumberScheme: 'RF',
		};
		transactions[1] = {...transactions[1], ...duplicateEntryReferenceDetails};
		provider.getAccountBalances.mockResolvedValueOnce(balances);
		provider.getAccountTransactions.mockResolvedValueOnce(fetchedTransactions(transactions));

		const firstResponse = await synchronizeDue(connection.id);
		if (!firstResponse) throw new Error('Expected automatic synchronization to run.');
		expect(firstResponse).toEqual(
			expect.objectContaining({
				status: 'SUCCEEDED',
				requestedFrom: null,
				accountsFetched: 1,
				balancesFetched: 2,
				transactionsFetched: 5,
				transactionsAdded: 5,
			}),
		);

		const persistedBalances = await balanceRows.find({
			where: {bankAccountId: bankAccount.id},
			order: {balanceType: 'ASC'},
		});
		expect(persistedBalances).toHaveLength(2);

		const persistedTransactions = await transactionRows.find({
			where: {bankAccountId: bankAccount.id},
		});
		expect(persistedTransactions).toHaveLength(5);
		expect(new Set(persistedTransactions.map(({stableIdentityKey}) => stableIdentityKey)).size).toBe(5);
		expect(persistedTransactions.find(({creditDebitIndicator}) => creditDebitIndicator === 'DBIT')?.amount).toBe(
			'-12.50000000',
		);
		const firstPersistedTransaction = persistedTransactions.find(
			({referenceNumber}) => referenceNumber === 'reference-sync-0',
		);
		const secondPersistedTransaction = persistedTransactions.find(
			({referenceNumber}) => referenceNumber === 'reference-sync-1',
		);
		expect(firstPersistedTransaction).toBeDefined();
		expect(secondPersistedTransaction).toBeDefined();
		expect(firstPersistedTransaction?.stableIdentityGroupKey).toEqual(
			secondPersistedTransaction?.stableIdentityGroupKey,
		);
		expect(firstPersistedTransaction?.stableIdentityKey).not.toEqual(secondPersistedTransaction?.stableIdentityKey);
		if (!firstPersistedTransaction || !secondPersistedTransaction) {
			throw new Error('Expected the two repeated-reference transactions to persist.');
		}
		await agent
			.patch(`/bank-transactions/${firstPersistedTransaction.id}/category`)
			.send({category: 'GROCERIES'})
			.expect(200);
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the categorization job is off in tests, so its result is set here.
		await transactionRows.update(
			{id: secondPersistedTransaction.id},
			{categorySource: 'AI', categoryStatus: 'COMPLETED'},
		);
		expect(firstPersistedTransaction).toMatchObject({
			transactionDate: '2026-08-24',
			transactionType: 'CARD_PAYMENT',
			bankTransactionCode: 'PMNT',
			bankTransactionSubCode: 'CARD',
			bankTransactionDescription: 'Card payment',
			displayDescription: 'Provider description 0',
			balanceAfterAmount: '110.95000000',
			balanceAfterCurrency: 'EUR',
			instructedAmount: '12.00000000',
			instructedCurrency: 'USD',
			exchangeRate: '0.923400000000000000',
			exchangeRateUnitCurrency: 'USD',
			exchangeRateType: 'SPOT',
			referenceNumber: 'reference-sync-0',
			referenceNumberScheme: 'RF',
		});

		const refreshedAccount = await accountRows.findOneBy({id: bankAccount.id});
		expect(refreshedAccount).toMatchObject({
			currentBalanceAmount: '123.45000000',
			currentBalanceType: 'AVAILABLE',
		});

		const safeConnectionsResponse = await agent.get('/bank-connections').expect(200);
		const safeConnection = safeConnectionsResponse.body.find(({id}: {id: string}) => id === connection.id);
		expect(safeConnection).toMatchObject({
			syncStatus: 'SUCCEEDED',
			lastSyncedAt: firstResponse.finishedAt,
			lastSuccessfulSyncAt: firstResponse.finishedAt,
			createdAt: connection.createdAt.toISOString(),
		});
		expect(safeConnection.bankAccounts[0].latestBalances).toEqual(
			expect.arrayContaining([
				expect.objectContaining({balanceType: 'AVAILABLE', amount: '123.45000000', isPrimary: true}),
				expect.objectContaining({balanceType: 'BOOKED', amount: '120.00000000', isPrimary: false}),
			]),
		);
		expect(JSON.stringify(safeConnectionsResponse.body)).not.toContain(sessionId);
		expect(JSON.stringify(safeConnectionsResponse.body)).not.toContain(bankAccount.providerAccountId);

		const transactionsResponse = await agent
			.get(`/bank-connections/${connection.id}/transactions?limit=5`)
			.expect(200);
		expect(transactionsResponse.body.transactions).toHaveLength(5);
		expect(JSON.stringify(transactionsResponse.body)).not.toContain('provider-transaction-sync');
		expect(JSON.stringify(transactionsResponse.body)).not.toContain('provider-entry-sync');
		expect(transactionsResponse.body.transactions[0]).not.toHaveProperty('bankAccountId');

		const priorFirstStableIdentityKey = firstPersistedTransaction.stableIdentityKey;
		const priorFirstStableIdentityGroupKey = firstPersistedTransaction.stableIdentityGroupKey;
		provider.getAccountBalances.mockResolvedValueOnce(balances);
		const updatedTransactions = sampleTransactions('sync');
		updatedTransactions[1] = {...updatedTransactions[1], ...duplicateEntryReferenceDetails};
		updatedTransactions[0] = {
			...updatedTransactions[0],
			providerTransactionId: 'provider-transaction-sync-0-refreshed',
			description: 'A'.repeat(81),
			counterpartyName: 'Updated Counterparty',
			bankTransactionDescription: 'Updated card payment',
			balanceAfterAmount: '111.95',
			referenceNumber: 'reference-sync-0-updated',
		};
		provider.getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([updatedTransactions[1], updatedTransactions[0], ...updatedTransactions.slice(2)]),
		);

		const secondResponse = await synchronizeDue(connection.id);
		if (!secondResponse) throw new Error('Expected the incremental automatic synchronization to run.');
		expect(secondResponse).toEqual(
			expect.objectContaining({
				status: 'SUCCEEDED',
				requestedFrom: expect.any(String),
				requestedTo: expect.any(String),
				transactionsAdded: 0,
			}),
		);
		expect(await transactionRows.count({where: {bankAccountId: bankAccount.id}})).toBe(5);
		expect(await balanceRows.count({where: {bankAccountId: bankAccount.id}})).toBe(4);
		const unchangedDuplicateEntryReferenceTransaction = await transactionRows.findOneBy({
			bankAccountId: bankAccount.id,
			referenceNumber: 'reference-sync-1',
		});
		expect(unchangedDuplicateEntryReferenceTransaction?.id).toBe(secondPersistedTransaction?.id);
		const updatedTransaction = await transactionRows.findOneBy({
			bankAccountId: bankAccount.id,
			referenceNumber: 'reference-sync-0-updated',
		});
		expect(updatedTransaction?.id).toBe(firstPersistedTransaction?.id);
		expect(updatedTransaction).toMatchObject({
			stableIdentityKey: priorFirstStableIdentityKey,
			stableIdentityGroupKey: priorFirstStableIdentityGroupKey,
			providerTransactionId: 'provider-transaction-sync-0-refreshed',
			description: 'A'.repeat(81),
			displayDescription: 'Updated Counterparty',
			counterpartyName: 'Updated Counterparty',
			bankTransactionDescription: 'Updated card payment',
			balanceAfterAmount: '111.95000000',
			referenceNumber: 'reference-sync-0-updated',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
		expect(unchangedDuplicateEntryReferenceTransaction).toMatchObject({
			categorySource: 'AI',
			categoryStatus: 'COMPLETED',
		});
		const described = {description: 'A'.repeat(81), displayDescription: 'Updated Counterparty'};
		const detail = await agent.get(`/bank-transactions/${firstPersistedTransaction.id}`).expect(200);
		expect(detail.body).toMatchObject(described);
		const summaries = await agent.get(`/bank-connections/${connection.id}/transactions?limit=5`).expect(200);
		expect(
			summaries.body.transactions.find(({id}: {id: string}) => id === firstPersistedTransaction.id),
		).toMatchObject(described);
	});
});
