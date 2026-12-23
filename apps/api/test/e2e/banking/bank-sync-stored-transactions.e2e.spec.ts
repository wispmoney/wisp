import {jest} from '@jest/globals';
import type {BankTransaction as BankTransactionResponse} from '@wisp/contracts';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {holdAiCategorizationE2e} from '../../utils/ai-categorization';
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
holdAiCategorizationE2e();

describe('Transactions a bank sync finds again', () => {
	let provider: BankProvider;
	let accountRows: BankingRepositories['accountRows'];
	let transactionRows: BankingRepositories['transactionRows'];

	beforeAll(() => {
		({accountRows, transactionRows} = bankingRepositories());
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	it('books a pending payment into the same row and keeps its category; only a changed description sets an AI or skipped row back to waiting for the model', async () => {
		const {agent, connection, bankAccount} = await connectBank(provider);
		const pending = {
			entry_reference: 'pending-booked-entry',
			transaction_amount: {amount: '12.50', currency: 'EUR'},
			credit_debit_indicator: 'DBIT',
			status: 'PDNG',
			transaction_date: '2026-08-24',
			remittance_information: ['Example Shop card payment'],
		};
		const pendingAi = {
			...pending,
			entry_reference: 'pending-booked-ai-entry',
			transaction_date: '2026-08-23',
			remittance_information: ['Example Bakery card payment'],
		};
		const pendingSkipped = {
			...pending,
			entry_reference: 'pending-booked-skipped-entry',
			transaction_date: '2026-08-22',
			remittance_information: ['Example Kiosk card payment'],
		};
		expect(
			await synchronizeProviderRows(provider, connection.id, [pending, pendingAi, pendingSkipped]),
		).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 3,
		});
		const stored = await transactionRows.findOneByOrFail({
			bankAccountId: bankAccount.id,
			entryReference: pending.entry_reference,
		});
		const storedAi = await transactionRows.findOneByOrFail({
			bankAccountId: bankAccount.id,
			entryReference: pendingAi.entry_reference,
		});
		const storedSkipped = await transactionRows.findOneByOrFail({
			bankAccountId: bankAccount.id,
			entryReference: pendingSkipped.entry_reference,
		});
		expect(stored).toMatchObject({
			transactionStatus: 'PDNG',
			bookingDate: '2026-08-24',
			bookingDateFilled: true,
			valueDate: '2026-08-24',
			valueDateFilled: true,
		});
		const datesReply = async () =>
			(await agent.get(`/bank-transactions/${stored.id}`).expect(200)).body as BankTransactionResponse;
		expect(await datesReply()).toMatchObject({
			date: '2026-08-24',
			transactionDate: '2026-08-24',
			bookingDate: null,
			valueDate: null,
		});
		const connectionDates = async () =>
			(
				(await agent.get(`/bank-connections/${connection.id}/transactions`).expect(200)).body
					.transactions as BankTransactionResponse[]
			).map(({id, bookingDate, valueDate}) => ({id, bookingDate, valueDate}));
		expect(await connectionDates()).toEqual([
			{id: stored.id, bookingDate: null, valueDate: null},
			{id: storedAi.id, bookingDate: null, valueDate: null},
			{id: storedSkipped.id, bookingDate: null, valueDate: null},
		]);
		await agent.patch(`/bank-transactions/${stored.id}/category`).send({category: 'GROCERIES'}).expect(200);
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the categorization job is off in tests, so its results are set here.
		await transactionRows.update(storedAi.id, {
			category: 'GROCERIES',
			categorySource: 'AI',
			categoryStatus: 'COMPLETED',
			categoryAppliedInputHash: storedAi.categoryInputHash,
		});
		await transactionRows.update(storedSkipped.id, {category: null, categoryStatus: 'SKIPPED'});
		const booked = {...pending, status: 'BOOK', booking_date: '2026-08-26', value_date: '2026-08-27'};
		const bookedAi = {...pendingAi, status: 'BOOK', booking_date: '2026-08-28'};
		const bookedSkipped = {...pendingSkipped, status: 'BOOK', value_date: '2026-08-27'};
		expect(await synchronizeProviderRows(provider, connection.id, [booked, bookedAi, bookedSkipped])).toMatchObject(
			{
				status: 'SUCCEEDED',
				transactionsAdded: 0,
			},
		);
		expect(await synchronizeProviderRows(provider, connection.id, [booked, bookedAi, bookedSkipped])).toMatchObject(
			{
				status: 'SUCCEEDED',
				transactionsAdded: 0,
			},
		);
		const rows = await transactionRows.findBy({bankAccountId: bankAccount.id});
		expect(rows).toHaveLength(3);
		const byId = new Map(rows.map((row) => [row.id, row]));
		expect(byId.get(stored.id)).toMatchObject({
			stableIdentityKey: stored.stableIdentityKey,
			transactionDate: '2026-08-24',
			bookingDate: '2026-08-26',
			bookingDateFilled: false,
			transactionStatus: 'BOOK',
			valueDate: '2026-08-27',
			valueDateFilled: false,
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
		expect(await datesReply()).toMatchObject({
			date: '2026-08-24',
			transactionDate: '2026-08-24',
			bookingDate: '2026-08-26',
			valueDate: '2026-08-27',
		});
		expect(byId.get(storedAi.id)).toMatchObject({
			bookingDate: '2026-08-28',
			category: 'GROCERIES',
			categorySource: 'AI',
			categoryStatus: 'COMPLETED',
			categoryInputHash: storedAi.categoryInputHash,
		});
		expect(byId.get(storedSkipped.id)).toMatchObject({category: null, categoryStatus: 'SKIPPED'});
		expect(await connectionDates()).toEqual([
			{id: stored.id, bookingDate: '2026-08-26', valueDate: '2026-08-27'},
			{id: storedAi.id, bookingDate: '2026-08-28', valueDate: null},
			{id: storedSkipped.id, bookingDate: null, valueDate: '2026-08-27'},
		]);

		const described = (row: typeof pending) => ({
			...row,
			remittance_information: ['Example Pharmacy card payment'],
		});
		await synchronizeProviderRows(provider, connection.id, [
			described(booked),
			described(bookedAi),
			described(bookedSkipped),
		]);
		const rechecked = await transactionRows.findOneByOrFail({id: storedAi.id});
		expect(rechecked).toMatchObject({category: 'GROCERIES', categorySource: 'AI', categoryStatus: 'PENDING'});
		expect(rechecked.categoryInputHash).not.toBe(storedAi.categoryInputHash);
		expect(await transactionRows.findOneByOrFail({id: storedSkipped.id})).toMatchObject({
			category: null,
			categoryStatus: 'PENDING',
		});
		expect(await transactionRows.findOneByOrFail({id: stored.id})).toMatchObject({
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
	});

	it('sends failed and not applicable rows with changed text, and a row without an input hash, back for a category on a re-sync, but not a row whose hash alone differs', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		const payments = ['failed', 'not-applicable', 'no-hash', 'other-hash'].map((reference, index) => ({
			...sampleTransactions('category-recheck')[0],
			providerTransactionId: `provider-${reference}`,
			entryReference: reference,
			amount: `${index + 1}.00`,
		}));
		const [failed, notApplicable, noHash, otherHash] = payments;
		await synchronizeQueued(provider, connection.id, payments);
		const inAccount = ({entryReference}: EnableBankingTransaction) => ({
			bankAccountId: bankAccount.id,
			entryReference,
		});
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the categorization job is off in tests, so its results are set here.
		await transactionRows.update(inAccount(failed), {categoryStatus: 'FAILED', categoryLastError: 'example_error'});
		await transactionRows.update(inAccount(notApplicable), {categoryStatus: 'NOT_APPLICABLE'});
		await transactionRows.update(inAccount(noHash), {categoryStatus: 'SKIPPED', categoryInputHash: null});
		await transactionRows.update(inAccount(otherHash), {
			categoryStatus: 'SKIPPED',
			categoryInputHash: 'example-other-hash',
		});

		const described = (payment: EnableBankingTransaction) => ({...payment, description: 'Example Pharmacy'});
		expect(
			await synchronizeQueued(provider, connection.id, [
				described(failed),
				described(notApplicable),
				noHash,
				otherHash,
			]),
		).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 0});

		const stateOf = async (payment: EnableBankingTransaction) => {
			const {categoryStatus, categoryLastError} = await transactionRows.findOneByOrFail(inAccount(payment));
			return {categoryStatus, categoryLastError};
		};
		for (const payment of [failed, notApplicable, noHash])
			expect(await stateOf(payment)).toEqual({categoryStatus: 'PENDING', categoryLastError: null});
		expect(await stateOf(otherHash)).toEqual({categoryStatus: 'SKIPPED', categoryLastError: null});
	});

	it('leaves a row the categorization worker holds unchanged on re-sync unless it becomes a currency exchange', async () => {
		const {connection, bankAccounts} = await connectBank(provider, {accounts: [{}, {currency: 'GBP'}]});
		const [payment, exchange, added] = sampleTransactions('held-categorization').map((transaction) => ({
			...transaction,
			creditDebitIndicator: 'DBIT' as const,
		}));
		const exchangeCredit: EnableBankingTransaction = {
			...exchange,
			providerTransactionId: 'provider-transaction-held-categorization-credit',
			entryReference: 'provider-entry-held-categorization-credit',
			currency: 'GBP',
			creditDebitIndicator: 'CRDT',
			description: 'Exchanged to GBP',
		};
		const synchronize = (
			eurTransactions: EnableBankingTransaction[],
			gbpTransactions: EnableBankingTransaction[],
		) => {
			provider.getAccountTransactions.mockImplementation(async (accountId) =>
				fetchedTransactions(
					accountId === bankAccounts[0].providerAccountId ? eurTransactions : gbpTransactions,
				),
			);
			return synchronizeDue(connection.id);
		};
		expect(await synchronize([payment, exchange], [])).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 2});
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the categorization job is off in tests, so its claim on the rows is set here.
		await transactionRows.update(
			{bankAccountId: bankAccounts[0].id},
			{categoryStatus: 'PROCESSING', categoryUpdatedAt: new Date()},
		);

		expect(
			await synchronize(
				[
					{...payment, description: 'Corrected provider description'},
					{...exchange, description: 'Exchanged to GBP'},
					added,
				],
				[exchangeCredit],
			),
		).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 2});

		const rows = await transactionRows.findBy({bankAccountId: bankAccounts[0].id});
		expect(rows).toHaveLength(3);
		expect(rows.find(({entryReference}) => entryReference === payment.entryReference)).toMatchObject({
			description: payment.description,
			financialEventType: null,
			categoryStatus: 'PROCESSING',
		});
		expect(rows.find(({entryReference}) => entryReference === exchange.entryReference)).toMatchObject({
			description: 'Exchanged to GBP',
			financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
			categoryStatus: 'NOT_APPLICABLE',
		});
	});

	it.each([
		['different-reference pending payment', 'payment-b'],
		['missing-reference stale pending input', undefined],
		['same-reference stale pending input', 'payment-a'],
	])('reserves the booked owner identity key for %s', async (_scenario, entryReference) => {
		const {agent, connection, bankAccount} = await connectBank(provider);
		const pending: EnableBankingTransaction = {
			...sampleTransactions('reserved-booked-key')[0],
			providerTransactionId: undefined,
			entryReference: 'payment-a',
			transactionDate: undefined,
			valueDate: undefined,
			status: 'PDNG',
		};
		const synchronize = (transaction: EnableBankingTransaction) =>
			synchronizeQueued(provider, connection.id, [transaction]);
		expect(await synchronize(pending)).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 1});
		const stored = await transactionRows.findOneByOrFail({bankAccountId: bankAccount.id});
		await agent.patch(`/bank-transactions/${stored.id}/category`).send({category: 'GROCERIES'}).expect(200);
		expect(await synchronize({...pending, status: 'BOOK', valueDate: '2026-08-27'})).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 0,
		});
		const booked = await transactionRows.findOneByOrFail({id: stored.id});
		expect(booked).toMatchObject({
			stableIdentityKey: stored.stableIdentityKey,
			transactionStatus: 'BOOK',
			valueDate: '2026-08-27',
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
		expect(booked.stableIdentityGroupKey).not.toBe(stored.stableIdentityGroupKey);

		expect(await synchronize({...pending, entryReference})).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 1,
		});
		const rows = await transactionRows.findBy({bankAccountId: bankAccount.id});
		expect(rows).toHaveLength(2);
		expect(await transactionRows.findOneByOrFail({id: stored.id})).toEqual(booked);
		const newPending = rows.find(({id}) => id !== stored.id)!;
		expect(newPending).toMatchObject({
			entryReference: entryReference ?? null,
			transactionStatus: 'PDNG',
			valueDate: null,
			stableIdentityGroupKey: stored.stableIdentityGroupKey,
		});
		expect(newPending.stableIdentityKey).not.toBe(booked.stableIdentityKey);
		expect(await synchronize({...pending, entryReference})).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 0,
		});
		expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(2);
		expect(await transactionRows.findOneByOrFail({id: stored.id})).toEqual(booked);
	});

	it('keeps the repeated pending payment the bank still sends when its twin books', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		const pending: EnableBankingTransaction = {
			...sampleTransactions('ambiguous-pending')[0],
			providerTransactionId: undefined,
			transactionDate: undefined,
			valueDate: undefined,
			status: 'PDNG',
		};
		provider.getAccountBalances.mockResolvedValueOnce(sampleBalances());
		provider.getAccountTransactions.mockResolvedValueOnce(fetchedTransactions([pending, pending]));
		expect(await synchronizeDue(connection.id)).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 2,
		});
		const stored = await transactionRows.findBy({bankAccountId: bankAccount.id});
		provider.getAccountBalances.mockResolvedValueOnce(sampleBalances());
		provider.getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([{...pending, status: 'BOOK', valueDate: '2026-08-27'}, pending]),
		);
		expect(await synchronizeDue(connection.id)).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 1,
		});
		const rows = await transactionRows.findBy({bankAccountId: bankAccount.id});
		expect(rows.map(({transactionStatus}) => transactionStatus).sort()).toEqual(['BOOK', 'PDNG']);
		const stillPending = rows.find(({transactionStatus}) => transactionStatus === 'PDNG')!;
		expect(stored.map(({id}) => id)).toContain(stillPending.id);
		expect(stored.map(({id}) => id)).not.toContain(
			rows.find(({transactionStatus}) => transactionStatus === 'BOOK')!.id,
		);
	});

	it('removes pending rows missing from a complete fetch and keeps pending own transfers out of totals, so totals count each payment once', async () => {
		const {agent, connection, bankAccount} = await connectBank(provider);
		const firstDay = addDays(dateInAppTimeZone(new Date()), -30);
		const day = (offset: number) => addDays(firstDay, offset);
		const savingsIban = 'GB33BUKB20201555555555';
		const holderName = 'Example Savings Holder';
		const savings = await storeBankData(agent, {
			bankName: 'Example Savings Bank',
			accounts: [
				{
					iban: savingsIban,
					name: holderName,
					transactions: [
						{amount: '40.00', bookingDate: day(1)},
						{amount: '60.00', bookingDate: day(1)},
					],
				},
			],
		});
		const [savingsLegId, savingsReleasedLegId] = savings.bankAccounts[0].transactionIds;
		const row = (
			reference: string,
			amount: string,
			status: string,
			bookingDate?: string,
			fields: Record<string, unknown> = {remittance_information: [`Example Shop ${reference}`]},
		) => ({
			entry_reference: reference,
			transaction_amount: {amount, currency: 'EUR'},
			credit_debit_indicator: 'DBIT',
			status,
			transaction_date: firstDay,
			...(bookingDate ? {booking_date: bookingDate, value_date: bookingDate} : {}),
			...fields,
		});
		const booked = row('lifecycle-booked', '10.00', 'BOOK', firstDay);
		const hold = row('lifecycle-hold', '50.00', 'PDNG');
		const tipPending = row('lifecycle-tip', '20.00', 'PDNG');
		const tipBooked = row('lifecycle-tip', '23.00', 'BOOK', day(2));
		const transferPending = row('lifecycle-transfer', '40.00', 'PDNG', undefined, {
			creditor_account: {iban: savingsIban},
			remittance_information: ['Example savings top-up'],
		});
		const transferBooked = {
			...transferPending,
			entry_reference: 'lifecycle-transfer-booked',
			status: 'BOOK',
			booking_date: day(1),
			value_date: day(1),
		};
		const releasedTransferPending = row('lifecycle-released-transfer', '60.00', 'PDNG', undefined, {
			creditor_account: {iban: savingsIban},
			remittance_information: ['Example savings top-up, cancelled'],
		});
		const namedTransferPending = row('lifecycle-named-transfer', '15.00', 'PDNG', undefined, {
			creditor: {name: holderName},
		});
		const namedTransferBooked = {...namedTransferPending, status: 'BOOK', booking_date: day(1)};
		const cardPending = row('lifecycle-card', '5.00', 'PDNG', undefined, {
			creditor: {name: holderName},
			bank_transaction_code: {code: 'CCRD'},
		});
		const ownTransferState = async () =>
			Object.fromEntries(
				(await transactionRows.findBy({bankAccountId: bankAccount.id}))
					.filter(({entryReference}) => entryReference !== null && /transfer|card/.test(entryReference))
					.map(({entryReference, transactionStatus, ownTransferEvidence, ownTransferCounterpartId}) => [
						entryReference,
						{transactionStatus, ownTransferEvidence, ownTransferCounterpartId},
					]),
			);
		const totals = async () =>
			(
				await agent
					.get('/bank-transactions/totals')
					.query({'filter[bankAccountIds][]': bankAccount.id})
					.expect(200)
			).body;
		const firstFetch = [
			booked,
			hold,
			tipPending,
			transferPending,
			releasedTransferPending,
			namedTransferPending,
			cardPending,
		];
		const firstRun = await synchronizeProviderRows(provider, connection.id, firstFetch);
		expect(firstRun).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 7});
		const coverage = async () => {
			const {syncCoveredFrom, syncCoveredThrough} = await accountRows.findOneByOrFail({
				id: bankAccount.id,
			});
			return [syncCoveredFrom, syncCoveredThrough];
		};
		expect(await coverage()).toEqual([day(1), firstRun!.requestedTo]);
		expect(await totals()).toMatchObject({count: 7, spending: '85.00', income: '0.00'});
		const releasedTransfer = await transactionRows.findOneByOrFail({
			bankAccountId: bankAccount.id,
			entryReference: 'lifecycle-released-transfer',
		});
		const pendingTransfer = await transactionRows.findOneByOrFail({
			bankAccountId: bankAccount.id,
			entryReference: 'lifecycle-transfer',
		});
		expect(await ownTransferState()).toEqual({
			'lifecycle-transfer': {
				transactionStatus: 'PDNG',
				ownTransferEvidence: 'IBAN',
				ownTransferCounterpartId: savingsLegId,
			},
			'lifecycle-released-transfer': {
				transactionStatus: 'PDNG',
				ownTransferEvidence: 'IBAN',
				ownTransferCounterpartId: savingsReleasedLegId,
			},
			'lifecycle-named-transfer': {
				transactionStatus: 'PDNG',
				ownTransferEvidence: 'NAME',
				ownTransferCounterpartId: null,
			},
			'lifecycle-card': {
				transactionStatus: 'PDNG',
				ownTransferEvidence: null,
				ownTransferCounterpartId: null,
			},
		});
		expect(await transactionRows.findOneByOrFail({id: savingsLegId})).toMatchObject({
			ownTransferEvidence: 'IBAN',
			ownTransferCounterpartId: pendingTransfer.id,
		});
		expect(await transactionRows.findOneByOrFail({id: savingsReleasedLegId})).toMatchObject({
			ownTransferEvidence: 'IBAN',
			ownTransferCounterpartId: releasedTransfer.id,
		});

		const unreadable = {entry_reference: 'lifecycle-unreadable', transaction_amount: {currency: 'EUR'}};
		await accountRows.update(bankAccount.id, {syncCoveredThrough: day(10)});
		expect(await synchronizeProviderRows(provider, connection.id, [booked, unreadable])).toMatchObject({
			status: 'PARTIAL',
			transactionsAdded: 0,
		});
		expect(await totals()).toMatchObject({count: 7, spending: '85.00'});
		expect(await coverage()).toEqual([day(1), day(10)]);

		expect(
			await synchronizeProviderRows(provider, connection.id, [
				booked,
				tipBooked,
				transferBooked,
				namedTransferBooked,
				cardPending,
			]),
		).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 2,
		});
		expect(provider.getAccountTransactions.mock.lastCall?.[1]).toMatchObject({dateFrom: firstDay});
		expect(await coverage()).toEqual([firstDay, firstRun!.requestedTo]);
		const rows = await transactionRows.findBy({bankAccountId: bankAccount.id});
		expect(rows.map(({amount, transactionStatus}) => [amount, transactionStatus]).sort()).toEqual([
			['-10.00000000', 'BOOK'],
			['-15.00000000', 'BOOK'],
			['-23.00000000', 'BOOK'],
			['-40.00000000', 'BOOK'],
			['-5.00000000', 'PDNG'],
		]);
		const bookedTransfer = rows.find(({entryReference}) => entryReference === 'lifecycle-transfer-booked')!;
		expect(await ownTransferState()).toEqual({
			'lifecycle-transfer-booked': {
				transactionStatus: 'BOOK',
				ownTransferEvidence: 'IBAN',
				ownTransferCounterpartId: savingsLegId,
			},
			'lifecycle-named-transfer': {
				transactionStatus: 'BOOK',
				ownTransferEvidence: 'NAME',
				ownTransferCounterpartId: null,
			},
			'lifecycle-card': {
				transactionStatus: 'PDNG',
				ownTransferEvidence: null,
				ownTransferCounterpartId: null,
			},
		});
		expect(await transactionRows.findOneByOrFail({id: savingsLegId})).toMatchObject({
			ownTransferEvidence: 'IBAN',
			ownTransferCounterpartId: bookedTransfer.id,
		});
		expect(await transactionRows.findOneByOrFail({id: savingsReleasedLegId})).toMatchObject({
			ownTransferEvidence: null,
			ownTransferCounterpartId: null,
		});
		expect(await totals()).toMatchObject({count: 5, spending: '38.00'});
	});

	it('keeps stored transaction ids when a re-sync adds rows, changes a reference or edits look-alike rows', async () => {
		const {agent, connection, bankAccounts} = await connectBank(provider, {accounts: [{name: 'Jane Example'}]});
		const storedPayment: EnableBankingTransaction = {
			providerTransactionId: 'stable-id-stored',
			entryReference: 'entry-stable-id-stored',
			amount: '12.50',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-20',
			valueDate: '2026-08-20',
			description: 'Example Store',
		};
		const newPayment: EnableBankingTransaction = {
			...storedPayment,
			providerTransactionId: 'stable-id-new',
			entryReference: 'entry-stable-id-new',
			bookingDate: '2026-08-21',
			valueDate: '2026-08-21',
		};
		const lookAlikes: EnableBankingTransaction[] = [
			'Example Cafe',
			'Example Bakery',
			'Example Deli',
			'Example Florist',
		].map((counterpartyName) => ({
			amount: '3.50',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-22',
			valueDate: '2026-08-22',
			description: `Card payment ${counterpartyName}`,
			counterpartyName,
		}));

		provider.getAccountTransactions.mockResolvedValueOnce(fetchedTransactions([storedPayment, ...lookAlikes]));
		await synchronizeDue(connection.id);
		const {id, createdAt} = await transactionRows.findOneByOrFail({
			bankAccountId: bankAccounts[0].id,
			providerTransactionId: storedPayment.providerTransactionId,
		});
		const lookAlikeIds = new Map(
			(await transactionRows.findBy({bankAccountId: bankAccounts[0].id, amount: '-3.50'})).map((row) => [
				row.counterpartyName,
				row.id,
			]),
		);
		// Enable Banking: sends no time of day.
		const sameDayOrder = async () => {
			const listed = await agent.get(`/bank-connections/${connection.id}/transactions?limit=10`).expect(200);
			return (listed.body.transactions as Array<{id: string}>).flatMap(({id}) =>
				[...lookAlikeIds].flatMap(([counterpartyName, lookAlikeId]) =>
					lookAlikeId === id ? [counterpartyName] : [],
				),
			);
		};
		const bankOrder = lookAlikes.map(({counterpartyName}) => counterpartyName);
		expect(await sameDayOrder()).toEqual(bankOrder);

		// Enable Banking: lists the newest booking first.
		provider.getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([newPayment, storedPayment, ...lookAlikes]),
		);
		await expect(synchronizeDue(connection.id)).resolves.toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 1,
		});

		expect(
			await transactionRows.findOneByOrFail({
				bankAccountId: bankAccounts[0].id,
				providerTransactionId: storedPayment.providerTransactionId,
			}),
		).toMatchObject({id, createdAt});
		const storedCount = await transactionRows.countBy({bankAccountId: bankAccounts[0].id});

		provider.getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([
				newPayment,
				{...storedPayment, entryReference: 'entry-stable-id-renamed'},
				...lookAlikes.toReversed().map((lookAlike) => ({
					...lookAlike,
					description: `${lookAlike.counterpartyName} 22.08 Exampletown`,
				})),
			]),
		);
		await expect(synchronizeDue(connection.id)).resolves.toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 0,
		});
		const rows = await transactionRows.findBy({bankAccountId: bankAccounts[0].id});
		expect(rows).toHaveLength(storedCount);
		expect(rows.find(({id: rowId}) => rowId === id)).toMatchObject({entryReference: 'entry-stable-id-renamed'});
		for (const [counterpartyName, lookAlikeId] of lookAlikeIds) {
			expect(rows.find(({id: rowId}) => rowId === lookAlikeId)).toMatchObject({
				counterpartyName,
				description: `${counterpartyName} 22.08 Exampletown`,
			});
		}
		expect(await sameDayOrder()).toEqual(bankOrder);
	});
});
