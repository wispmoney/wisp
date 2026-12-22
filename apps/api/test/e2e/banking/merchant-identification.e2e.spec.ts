import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankTransaction, RecurringSeriesLists} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {In, Repository} from 'typeorm';

import {
	IDENTIFY_MERCHANTS_JOB,
	MERCHANT_LOGO_QUEUE,
	RECONCILE_MERCHANT_LOGOS_JOB,
} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {enableMerchantLogosE2e, getApp} from '../../setup/e2e.setup';
import {bankRow} from '../../utils/bank-rows';
import {type JobRef, runJob, waitForIdleQueue} from '../../utils/job-utils';
import {DAY_MS, type MerchantSources, mockMerchantSources} from '../../utils/merchant-sources';
import {createOwner, storeBankData} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableMerchantLogosE2e();

const RECONCILE: JobRef = {queue: MERCHANT_LOGO_QUEUE, job: RECONCILE_MERCHANT_LOGOS_JOB};

describe('Merchant identification', () => {
	jest.setTimeout(30_000);

	let merchants: Repository<Merchant>;
	let sources: MerchantSources;

	beforeAll(async () => {
		merchants = getApp().get(getRepositoryToken(Merchant));
		sources = await mockMerchantSources();
	});

	beforeEach(() => sources.reset());

	afterAll(() => jest.restoreAllMocks());

	async function storeCardPayment(agent: TestAgent, day: string, amount: string, description: string) {
		const {bankAccounts} = await storeBankData(agent, {
			accounts: [{transactions: [bankRow(day, amount, {description, transactionType: 'CARD_PAYMENT'})]}],
		});
		return bankAccounts[0].transactionIds[0];
	}

	const identified = (accountId: string, key: string) =>
		waitFor(
			() => merchants.findOneByOrFail({accountId, key}),
			({status}) => status !== 'PENDING',
		);

	it('leaves two equal yearly payments to a payee identified as a person out of recurring payments', async () => {
		const neighbour = await createOwner();
		await storeBankData(neighbour.agent, {
			accounts: [{transactions: [bankRow('2026-03-12', '-5.00', {counterpartyName: 'Jane Example'})]}],
		});
		expect(await identified(neighbour.id, 'jane example')).toMatchObject({status: 'NONE', kind: 'PERSON'});
		sources.outages.identification = true;
		const {id, agent} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: ['2025-03-10', '2026-03-12'].map((date) =>
								bankRow(date, '-120.00', {
									counterpartyName: 'Jane Example',
									category: 'LOANS_AND_DEBT',
								}),
							),
						},
					],
				},
			],
		});
		const expenses = async () =>
			(
				(await agent.get('/recurring-series').query({asOf: '2026-10-17'}).expect(200))
					.body as RecurringSeriesLists
			).expenses.series;
		expect(await expenses()).toEqual([expect.objectContaining({name: 'Jane Example', cadence: 'YEARLY'})]);

		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
		sources.outages.identification = false;
		await runJob(RECONCILE);

		expect(await identified(id, 'jane example')).toMatchObject({status: 'NONE', kind: 'PERSON'});
		expect(await expenses()).toEqual([]);
	});

	it('keeps merchants pending while the model is unavailable, sends one account per call, and identifies them once it recovers', async () => {
		sources.outages.identification = true;
		const account = await createOwner();
		const purchase = await storeCardPayment(
			account.agent,
			'2026-10-06',
			'-3.10',
			'BEA, Betaalpas Example Shop,PAS123 NR:XX003, 06.10.26/08:00 Example City',
		);
		await waitFor(
			() => Promise.resolve(sources.identify.mock.calls.length),
			(calls) => calls === 1,
		);
		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
		expect(await merchants.findOneByOrFail({accountId: account.id})).toMatchObject({
			status: 'PENDING',
			attempts: 0,
		});

		const neighbour = await createOwner();
		sources.identify.mockClear();
		await storeCardPayment(neighbour.agent, '2026-10-06', '-5.00', 'Example Pay');
		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);
		expect(sources.identify.mock.calls.map(([inputs]) => inputs.map(({name}) => name))).toEqual([['Example Pay']]);

		const mine = await merchants.findOneByOrFail({accountId: account.id});
		const theirs = await merchants.findOneByOrFail({accountId: neighbour.id});
		const identifyJob = (merchantIds: string[]): JobRef => ({
			queue: MERCHANT_LOGO_QUEUE,
			job: IDENTIFY_MERCHANTS_JOB,
			data: {merchantIds},
		});
		sources.identify.mockClear();
		await runJob(identifyJob([mine.id, theirs.id]));
		expect(sources.identify.mock.calls.map(([inputs]) => inputs.length)).toEqual([1]);

		await merchants.update(theirs.id, {retryAfter: new Date(Date.now() + DAY_MS)});
		sources.identify.mockClear();
		await runJob(identifyJob([theirs.id]));
		expect(sources.identify).not.toHaveBeenCalled();
		await merchants.update(theirs.id, {retryAfter: null});

		sources.outages.identification = false;
		await runJob(RECONCILE);
		const {merchantLogoUrl} = await waitFor(
			async () => (await account.agent.get(`/bank-transactions/${purchase}`).expect(200)).body as BankTransaction,
			(row) => row.merchantLogoUrl !== null,
		);
		expect(merchantLogoUrl).toMatch(/^\/merchant-logos\//);
		expect(await identified(neighbour.id, 'example pay')).toMatchObject({status: 'IDENTIFIED'});
		const accountsPerCall = await Promise.all(
			sources.identify.mock.calls.map(async ([inputs]) => {
				const rows = await merchants.findBy({id: In(inputs.map(({correlationId}) => correlationId))});
				return [...new Set(rows.map(({accountId}) => accountId))];
			}),
		);
		expect(accountsPerCall.flat()).toEqual(expect.arrayContaining([account.id, neighbour.id]));
		expect(accountsPerCall.every((accounts) => accounts.length === 1)).toBe(true);
		const logos = getApp().get<Repository<MerchantLogo>>(getRepositoryToken(MerchantLogo));
		expect(await logos.countBy({domain: 'shop.example.test'})).toBe(1);
	});

	it('gives a business the company of the brand’s first identified merchant, and a payment service its own brand', async () => {
		const {id, agent} = await createOwner();
		await storeCardPayment(agent, '2026-10-07', '-9.99', 'Example Tunes');
		const first = await identified(id, 'example tunes');
		expect(first).toMatchObject({status: 'IDENTIFIED', brand: 'Example Tunes', company: 'Example Media'});

		await storeCardPayment(agent, '2026-10-09', '25.00', 'Example Tunes Pay');
		const payment = await identified(id, 'example tunes pay');
		expect(payment).toMatchObject({status: 'IDENTIFIED', brand: 'Example Tunes', company: 'Example Tunes'});
		expect(payment.createdAt.getTime()).toBeGreaterThan(first.createdAt.getTime());
		await merchants.query(`UPDATE merchants SET "updatedAt" = now() + interval '1 hour' WHERE id = $1`, [first.id]);

		await storeCardPayment(agent, '2026-10-08', '-4.99', 'Example Tunes Online');
		expect(await identified(id, 'example tunes online')).toMatchObject({
			status: 'IDENTIFIED',
			brand: 'Example Tunes',
			company: 'Example Media',
		});
	});
});
