import {getQueueToken} from '@nestjs/bullmq';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankTransactionTotals, ReportingCurrency} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {isDeepStrictEqual} from 'node:util';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In, Repository} from 'typeorm';

import {BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion-queue.constants';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';

import {syntheticEcbCsv} from '../../fixtures/ecb-rates.fixture';
import {enableQueuedJobsE2e, getApp} from '../../setup/e2e.setup';
import {deadlockOnce} from '../../utils/deadlock';
import {createOwner, storeBankData} from '../../utils/owner';
import {rowLock, waitFor} from '../../utils/wait-utils';

enableQueuedJobsE2e();

const ECB_PATH = /\/D\.([A-Z]{3})\./;
const UNCONVERTED = {amountInBaseCurrency: null, baseAmountMethod: null, baseAmountRateDate: null};
const ecb = (amountInBaseCurrency: string) => ({
	amountInBaseCurrency,
	baseAmountMethod: 'ECB',
	baseAmountRateDate: '2026-09-04',
});

describe('A change of reporting currency', () => {
	let ecbAnswers: Promise<void>;
	const network = globalThis.fetch;

	beforeEach(() => {
		ecbAnswers = Promise.resolve();
		jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
			const url = new URL(input instanceof Request ? input.url : input);
			const currency = ECB_PATH.exec(url.pathname)?.[1];
			if (!currency) return network(input, init);
			await ecbAnswers;
			const {startPeriod, endPeriod} = Object.fromEntries(url.searchParams);
			return new Response(syntheticEcbCsv(currency, startPeriod, endPeriod));
		});
	});

	afterEach(() => jest.restoreAllMocks());

	async function readiness(agent: TestAgent) {
		const {currency, recalculating} = (await agent.get('/reporting-currency').expect(200))
			.body as ReportingCurrency;
		const totals = (await agent.get('/bank-transactions/totals').expect(200)).body as BankTransactionTotals;
		return {currency, recalculating, totals};
	}

	async function storedRows(ids: string[]) {
		const rows = await getApp()
			.get<Repository<BankTransaction>>(getRepositoryToken(BankTransaction))
			.findBy({id: In(ids)});
		return ids.map((id) => {
			const {
				amountInBaseCurrency,
				baseAmountMethod,
				baseAmountRateDate,
				updatedAt: _updatedAt,
				...transaction
			} = rows.find((row) => row.id === id)!;
			return {converted: {amountInBaseCurrency, baseAmountMethod, baseAmountRateDate}, transaction};
		});
	}

	it('converts every amount again into the new currency while the transactions stay as they are', async () => {
		const bookingDate = '2026-09-04';
		const shopping = {category: 'SHOPPING', categorySource: 'MANUAL'} as const;
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{currency: 'EUR', transactions: [{amount: '-10.00', bookingDate, ...shopping}]},
						{
							currency: 'GBP',
							transactions: [
								{amount: '-10.00', bookingDate, ...shopping},
								{amount: '20.00', bookingDate},
								{amount: '-5.00', currency: 'CHF', bookingDate},
							],
						},
					],
				},
			],
		});
		const ids = bankData[0].bankAccounts.flatMap(({transactionIds}) => transactionIds);
		const settled = () =>
			waitFor(
				() => readiness(agent),
				({recalculating}) => !recalculating,
				20_000,
			);
		await agent.put('/reporting-currency').send({currency: 'EUR'}).expect(200);
		expect(await settled()).toMatchObject({
			currency: 'EUR',
			totals: {baseCurrency: 'EUR', spending: '22.50', income: '25.00', excluded: {missingBaseAmount: 1}},
		});
		const before = await storedRows(ids);
		let answerEcb!: () => void;
		ecbAnswers = new Promise((resolve) => (answerEcb = resolve));

		await agent.put('/reporting-currency').send({currency: 'USD'}).expect(200);

		expect(await readiness(agent)).toMatchObject({
			currency: 'USD',
			recalculating: true,
			totals: {baseCurrency: null},
		});
		expect((await storedRows(ids)).map(({converted}) => converted)).toEqual(ids.map(() => UNCONVERTED));

		answerEcb();

		expect(await settled()).toMatchObject({
			currency: 'USD',
			totals: {baseCurrency: 'USD', spending: '28.13', income: '31.25', excluded: {missingBaseAmount: 1}},
		});
		const after = await storedRows(ids);
		expect(after.map(({converted}) => converted)).toEqual([
			ecb('-12.50'),
			ecb('-15.63'),
			ecb('31.25'),
			UNCONVERTED,
		]);
		expect(after.map(({transaction}) => transaction)).toEqual(before.map(({transaction}) => transaction));

		await agent.put('/reporting-currency').send({currency: 'USD'}).expect(200);
		expect(await readiness(agent)).toMatchObject({currency: 'USD', recalculating: false});
		expect((await storedRows(ids))[0].converted).toEqual(ecb('-12.50'));
	}, 60_000);

	it('changes the currency after Postgres cancelled the change once for a deadlock', async () => {
		const {id, agent, bankData} = await createOwner({
			bankData: [{accounts: [{currency: 'EUR', transactions: [{amount: '-10.00', bookingDate: '2026-09-04'}]}]}],
		});

		const changed = await deadlockOnce(
			{
				held: rowLock('bank_transactions', bankData[0].bankAccounts[0].transactionIds[0]),
				wanted: rowLock('accounts', id),
			},
			() => agent.put('/reporting-currency').send({currency: 'USD'}).expect(200),
		);

		expect(changed.body).toMatchObject({currency: 'USD'});
	});

	it('converts new rows in a pass that follows a failed one', async () => {
		const {id: ownerId, agent} = await createOwner({bankData: [{accounts: [{currency: 'EUR'}]}]});
		await agent.put('/reporting-currency').send({currency: 'EUR'}).expect(200);
		await waitFor(
			() => readiness(agent),
			({recalculating}) => !recalculating,
		);
		const bankAccounts = getApp().get(DataSource).getRepository(BankAccount);
		const find = bankAccounts.find.bind(bankAccounts);
		const passFails = jest.spyOn(bankAccounts, 'find').mockImplementation(async (options) => {
			if (isDeepStrictEqual(options?.where, {isActive: true})) throw new Error('database read failed');
			return find(options);
		});
		const storeForeignRow = () =>
			storeBankData(agent, {
				accounts: [{currency: 'RON', transactions: [{amount: '-10.00', bookingDate: '2026-09-04'}]}],
			});
		const [failedRow] = (await storeForeignRow()).bankAccounts[0].transactionIds;
		const queue = getApp().get<Queue>(getQueueToken(BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE));
		await waitFor(
			async () => (await queue.getJob(`reporting-currency-${ownerId}-rows`))?.getState(),
			(state) => state === 'failed',
		);
		passFails.mockRestore();
		expect((await storedRows([failedRow]))[0].converted).toEqual(UNCONVERTED);

		const [newRow] = (await storeForeignRow()).bankAccounts[0].transactionIds;

		const rows = await waitFor(
			() => storedRows([failedRow, newRow]),
			(stored) => stored.every(({converted}) => converted.amountInBaseCurrency !== null),
		);
		expect(rows.map(({converted}) => converted)).toEqual([ecb('-2.00'), ecb('-2.00')]);
	});
});
