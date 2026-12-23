import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {JobType, Queue} from 'bullmq';
import {DataSource, DeepPartial, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {
	BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE,
	RECOMPUTE_OWN_TRANSFERS_JOB,
} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion-queue.constants';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import type {
	BankTransactionCategorizationResult,
	MerchantIdentification,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	CATEGORIZE_BANK_TRANSACTIONS_JOB,
} from '@modules/banking/categorization/categorization-queue.constants';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {DerivedDataRefreshService} from '@modules/banking/derived-data-refresh.service';
import {
	IDENTIFY_MERCHANTS_JOB,
	MERCHANT_LOGO_QUEUE,
} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {enableAiCategorizationE2e, enableMerchantLogosE2e, getApp} from '../../setup/e2e.setup';
import {deadlockOnce} from '../../utils/deadlock';
import {runJob} from '../../utils/job-utils';
import {createOwner} from '../../utils/owner';
import {aroundQuery} from '../../utils/query-utils';
import {failRedisWrites} from '../../utils/redis-hold';
import {rowLock} from '../../utils/wait-utils';

enableAiCategorizationE2e();
enableMerchantLogosE2e();

function stubProviders(): void {
	jest.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'categorize').mockImplementation(
		async (transactions): Promise<readonly BankTransactionCategorizationResult[]> =>
			transactions.map(({correlationId}) => ({
				correlationId,
				category: 'SHOPPING',
				confidence: 0.5,
				provider: 'claude-api',
				model: 'test-model',
			})),
	);
	jest.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'identifyMerchants').mockImplementation(
		async (inputs): Promise<readonly MerchantIdentification[]> =>
			inputs.map(({correlationId}) => ({
				correlationId,
				kind: 'UNCLEAR',
				brand: null,
				company: null,
				domain: null,
				domainConfident: false,
			})),
	);
}
stubProviders();

const HOLDER = 'Jane Example';
const EUR_IBAN = 'NL91ABNA0417164300';
const SAVINGS_IBAN = 'DE89370400440532013000';
const USD_IBAN = 'GB82WEST12345698765432';

describe('DerivedDataRefreshService', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;
	let accounts: Repository<Account>;
	let merchants: Repository<Merchant>;
	let service: DerivedDataRefreshService;
	let categorizationQueue: Queue;
	let logoQueue: Queue;

	beforeAll(async () => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		accounts = app.get(getRepositoryToken(Account));
		merchants = app.get(getRepositoryToken(Merchant));
		service = app.get(DerivedDataRefreshService);
		categorizationQueue = app.get(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));
		logoQueue = app.get(getQueueToken(MERCHANT_LOGO_QUEUE));
		await Promise.all([categorizationQueue.pause(), logoQueue.pause()]);
	});

	afterEach(() => {
		jest.restoreAllMocks();
		stubProviders();
	});

	afterAll(async () => {
		await Promise.all([categorizationQueue.resume(), logoQueue.resume()]);
	});

	const QUEUED_STATES: JobType[] = ['waiting', 'prioritized', 'delayed'];

	const queuedForCategorization = async () =>
		(await categorizationQueue.getJobs(QUEUED_STATES))
			.filter(({name}) => name === CATEGORIZE_BANK_TRANSACTIONS_JOB)
			.flatMap(({data}) => (data as {transactionIds: string[]}).transactionIds)
			.sort();

	const ownerMerchants = async (owner: {id: string}) => {
		const queued = new Set(
			(await logoQueue.getJobs(QUEUED_STATES))
				.filter(({name}) => name === IDENTIFY_MERCHANTS_JOB)
				.flatMap(({data}) => (data as {merchantIds: string[]}).merchantIds),
		);
		return (await merchants.find({where: {accountId: owner.id}, order: {key: 'ASC'}})).map(({id, key}) => ({
			key,
			queued: queued.has(id),
		}));
	};

	const changeNotes = async (owner: {id: string}) => {
		const [{count}] = await app
			.get(DataSource)
			.query<Array<{count: number}>>(
				`SELECT COUNT(*)::int AS "count" FROM "bank_history_changes" WHERE "accountId" = $1`,
				[owner.id],
			);
		return count;
	};

	const sortedIds = (...transactions: Array<{id: string}>) => transactions.map(({id}) => id).sort();

	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures writes only what the route can't: accounts and rows no refresh has seen, since the route ends with one.
	async function createUnrefreshedOwner() {
		const owner = await createOwner();
		const connection = await fixtures.createConnection(owner);
		const [current, savings, usd] = await fixtures.createBankAccounts(connection, [
			{iban: EUR_IBAN, name: HOLDER, currency: 'EUR'},
			{iban: SAVINGS_IBAN, name: HOLDER, currency: 'EUR'},
			{iban: USD_IBAN, name: HOLDER, currency: 'USD'},
		]);
		return {owner, current, savings, usd};
	}

	async function createSavingsTransfer(current: BankAccount, savings: BankAccount, amount: string, day: string) {
		const leg: DeepPartial<BankTransaction> = {bookingDate: day, valueDate: day, description: 'Savings top-up'};
		return [
			await fixtures.createTransaction(current, {
				...leg,
				amount: `-${amount}`,
				creditDebitIndicator: 'DBIT',
				counterpartyIban: SAVINGS_IBAN,
			}),
			await fixtures.createTransaction(savings, {...leg, amount, creditDebitIndicator: 'CRDT'}),
		] as const;
	}

	async function createExchange(current: BankAccount, usd: BankAccount) {
		const leg: DeepPartial<BankTransaction> = {
			bookingDate: '2026-01-10',
			valueDate: '2026-01-10',
			description: 'Exchanged to USD',
		};
		return [
			await fixtures.createTransaction(current, {
				...leg,
				amount: '-10.00',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				counterpartyName: HOLDER,
			}),
			await fixtures.createTransaction(usd, {
				...leg,
				amount: '12.00',
				currency: 'USD',
				creditDebitIndicator: 'CRDT',
			}),
		] as const;
	}

	async function createPurchase(account: BankAccount, shop: string, day: string) {
		return fixtures.createTransaction(account, {
			bookingDate: day,
			valueDate: day,
			amount: '-7.50',
			creditDebitIndicator: 'DBIT',
			counterpartyName: shop,
			description: shop,
		});
	}

	const labels = async (...transactions: Array<{id: string}>) =>
		(
			await fixtures.transactions.find({
				select: {id: true, financialEventType: true, ownTransferEvidence: true, ownTransferCounterpartId: true},
				where: transactions.map(({id}) => ({id})),
			})
		)
			.sort(
				(a, b) => transactions.findIndex(({id}) => id === a.id) - transactions.findIndex(({id}) => id === b.id),
			)
			.map(({financialEventType, ownTransferEvidence, ownTransferCounterpartId}) => ({
				financialEventType,
				ownTransferEvidence,
				ownTransferCounterpartId,
			}));

	const exchangeLeg = {
		financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
		ownTransferEvidence: null,
		ownTransferCounterpartId: null,
	};
	const unlabelled = {financialEventType: null, ownTransferEvidence: null, ownTransferCounterpartId: null};
	const ownTransferLeg = (counterpart: {id: string}) => ({
		financialEventType: null,
		ownTransferEvidence: 'IBAN',
		ownTransferCounterpartId: counterpart.id,
	});

	const failNextRecompute = (lock: string, owner: {id: string}) =>
		aroundQuery(`hashtext('${lock}'`, {
			parameter: owner.id,
			before: async () => {
				throw new Error('Synthetic connection loss');
			},
		});

	it('after a sync write, settles the reporting currency, labels the written rows and queues them for categorization and logos', async () => {
		const {owner, current, savings, usd} = await createUnrefreshedOwner();
		const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
		const [writtenDebit, writtenCredit] = await createSavingsTransfer(current, savings, '25.00', '2026-01-12');
		const [formerCounterpart, formerCounterpartPartner] = await createSavingsTransfer(
			current,
			savings,
			'40.00',
			'2026-01-14',
		);
		const [untouchedDebit, untouchedCredit] = await createSavingsTransfer(current, savings, '55.00', '2026-01-16');
		const writtenPurchase = await createPurchase(current, 'Example Shop', '2026-01-17');
		await createPurchase(current, 'Other Example Shop', '2026-01-18');
		const writtenIds = [exchangeDebit.id, exchangeCredit.id, writtenDebit.id, writtenCredit.id, writtenPurchase.id];

		await service.refresh(owner.id, {
			kind: 'sync-write',
			writtenIds,
			formerCounterpartIds: [formerCounterpart.id],
		});

		expect(await labels(exchangeDebit, exchangeCredit)).toEqual([exchangeLeg, exchangeLeg]);
		expect(await labels(writtenDebit, writtenCredit)).toEqual([
			ownTransferLeg(writtenCredit),
			ownTransferLeg(writtenDebit),
		]);
		expect(await labels(formerCounterpart, formerCounterpartPartner)).toEqual([
			ownTransferLeg(formerCounterpartPartner),
			ownTransferLeg(formerCounterpart),
		]);
		expect(await labels(untouchedDebit, untouchedCredit)).toEqual([unlabelled, unlabelled]);
		expect(await accounts.findOneByOrFail({id: owner.id})).toMatchObject({baseCurrencyState: 'SETUP_PENDING'});
		expect(await queuedForCategorization()).toEqual(sortedIds(writtenPurchase));
		expect(await ownerMerchants(owner)).toEqual([{key: 'example shop', queued: true}]);
	});

	it('after a sync write that unpaired an exchange, labels the leg it did not write as an own transfer and queues the other leg for categorization', async () => {
		const {owner, current, savings, usd} = await createUnrefreshedOwner();
		const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
		await service.refresh(owner.id, {kind: 'failed-sync-write'});
		const [untouchedDebit, untouchedCredit] = await createSavingsTransfer(current, savings, '55.00', '2026-01-16');
		await fixtures.transactions.update(exchangeCredit.id, {description: 'Corrected provider description'});

		await service.refresh(owner.id, {
			kind: 'sync-write',
			writtenIds: [exchangeCredit.id],
			formerCounterpartIds: [],
		});

		expect(await labels(exchangeDebit, exchangeCredit, untouchedDebit, untouchedCredit)).toEqual([
			{financialEventType: null, ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
			unlabelled,
			unlabelled,
			unlabelled,
		]);
		expect(await queuedForCategorization()).toEqual(sortedIds(exchangeCredit));
	});

	it('after a file write, settles the reporting currency, labels the whole history and queues the written rows for categorization and the owner for logos', async () => {
		const {owner, current, savings, usd} = await createUnrefreshedOwner();
		const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
		const [writtenDebit, writtenCredit] = await createSavingsTransfer(current, savings, '25.00', '2026-01-12');
		const [untouchedDebit, untouchedCredit] = await createSavingsTransfer(current, savings, '55.00', '2026-01-16');
		const writtenPurchase = await createPurchase(current, 'Example Shop', '2026-01-17');
		const other = await createUnrefreshedOwner();
		await createPurchase(other.current, 'Other Example Shop', '2026-01-17');
		const writtenIds = [writtenDebit.id, writtenCredit.id, writtenPurchase.id];

		await service.refresh(owner.id, {kind: 'file-write', writtenIds});

		expect(
			await labels(exchangeDebit, exchangeCredit, writtenDebit, writtenCredit, untouchedDebit, untouchedCredit),
		).toEqual([
			exchangeLeg,
			exchangeLeg,
			ownTransferLeg(writtenCredit),
			ownTransferLeg(writtenDebit),
			ownTransferLeg(untouchedCredit),
			ownTransferLeg(untouchedDebit),
		]);
		expect(await accounts.findOneByOrFail({id: owner.id})).toMatchObject({baseCurrencyState: 'SETUP_PENDING'});
		expect(await queuedForCategorization()).toEqual(sortedIds(writtenPurchase));
		expect(await ownerMerchants(owner)).toEqual([{key: 'example shop', queued: true}]);
		expect(await ownerMerchants(other.owner)).toEqual([]);
	});

	it.each(['authorization', 'removal'] as const)(
		'after %s, labels exchanges and own transfers over the whole history and leaves a choice among several currencies for the sync',
		async (kind) => {
			const {owner, current, savings, usd} = await createUnrefreshedOwner();
			const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
			const [transferDebit, transferCredit] = await createSavingsTransfer(
				current,
				savings,
				'55.00',
				'2026-01-16',
			);
			await createPurchase(current, 'Example Shop', '2026-01-17');

			await service.refresh(owner.id, {kind});

			expect(await labels(exchangeDebit, exchangeCredit, transferDebit, transferCredit)).toEqual([
				exchangeLeg,
				exchangeLeg,
				ownTransferLeg(transferCredit),
				ownTransferLeg(transferDebit),
			]);
			expect(await accounts.findOneByOrFail({id: owner.id})).toMatchObject({baseCurrencyState: null});
			expect(await queuedForCategorization()).toEqual([]);
			expect(await ownerMerchants(owner)).toEqual([]);
		},
	);

	it.each([
		['converted amounts', {amountsConverted: true, reportingCurrencyChanged: false}],
		['a reporting currency change', {amountsConverted: false, reportingCurrencyChanged: true}],
	] as const)(
		'after %s, an exchange whose marker is gone is unpaired, its leg that is not an own transfer is queued for categorization and own transfers are labelled over the whole history',
		async (_, changed) => {
			const {owner, current, savings, usd} = await createUnrefreshedOwner();
			const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
			await service.refresh(owner.id, {kind: 'failed-sync-write'});
			const [transferDebit, transferCredit] = await createSavingsTransfer(
				current,
				savings,
				'55.00',
				'2026-01-16',
			);
			await fixtures.transactions.update(exchangeCredit.id, {description: 'Corrected provider description'});

			await service.refresh(owner.id, {kind: 'converted-amounts', ...changed});

			expect(await labels(exchangeDebit, exchangeCredit, transferDebit, transferCredit)).toEqual([
				{financialEventType: null, ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
				unlabelled,
				ownTransferLeg(transferCredit),
				ownTransferLeg(transferDebit),
			]);
			expect(await queuedForCategorization()).toEqual(sortedIds(exchangeCredit));
			expect(await ownerMerchants(owner)).toEqual([]);
		},
	);

	it('after converted amounts that changed no exchange label, leaves own transfers alone', async () => {
		const {owner, current, savings, usd} = await createUnrefreshedOwner();
		const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
		await service.refresh(owner.id, {kind: 'failed-sync-write'});
		const [transferDebit, transferCredit] = await createSavingsTransfer(current, savings, '55.00', '2026-01-16');

		await service.refresh(owner.id, {
			kind: 'converted-amounts',
			amountsConverted: true,
			reportingCurrencyChanged: false,
		});

		expect(await labels(exchangeDebit, exchangeCredit, transferDebit, transferCredit)).toEqual([
			exchangeLeg,
			exchangeLeg,
			unlabelled,
			unlabelled,
		]);
		expect(await queuedForCategorization()).toEqual([]);
	});

	it('after a conversion pass that changed nothing, recomputes nothing', async () => {
		const {owner, current, savings, usd} = await createUnrefreshedOwner();
		const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
		const [transferDebit, transferCredit] = await createSavingsTransfer(current, savings, '55.00', '2026-01-16');

		await service.refresh(owner.id, {
			kind: 'converted-amounts',
			amountsConverted: false,
			reportingCurrencyChanged: false,
		});

		expect(await labels(exchangeDebit, exchangeCredit, transferDebit, transferCredit)).toEqual([
			unlabelled,
			unlabelled,
			unlabelled,
			unlabelled,
		]);
	});

	it('after a failed sync write, labels exchanges and own transfers over the whole history', async () => {
		const {owner, current, savings, usd} = await createUnrefreshedOwner();
		const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
		const [transferDebit, transferCredit] = await createSavingsTransfer(current, savings, '55.00', '2026-01-16');

		await service.refresh(owner.id, {kind: 'failed-sync-write'});

		expect(await labels(exchangeDebit, exchangeCredit, transferDebit, transferCredit)).toEqual([
			exchangeLeg,
			exchangeLeg,
			ownTransferLeg(transferCredit),
			ownTransferLeg(transferDebit),
		]);
	});

	it('settles the reporting currency after Postgres cancelled the change once for a deadlock', async () => {
		const owner = await createOwner();
		await fixtures.createBankAccounts(await fixtures.createConnection(owner), [{currency: 'EUR'}]);

		await deadlockOnce(
			{
				held: rowLock('accounts', owner.id),
				wanted: [`SELECT pg_advisory_xact_lock(hashtext('reporting-currency:' || $1))`, owner.id],
			},
			() => service.refresh(owner.id, {kind: 'authorization'}),
		);

		expect(await accounts.findOneByOrFail({id: owner.id})).toMatchObject({baseCurrency: 'EUR'});
	});

	it.each(['currency-exchange', 'own-transfer'] as const)(
		'labels exchanges and own transfers after Postgres cancelled the %s recompute once for a deadlock',
		async (recompute) => {
			const {owner, current, savings, usd} = await createUnrefreshedOwner();
			const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
			const [transferDebit, transferCredit] = await createSavingsTransfer(
				current,
				savings,
				'55.00',
				'2026-01-16',
			);
			const written = recompute === 'currency-exchange' ? exchangeDebit : transferDebit;

			await deadlockOnce(
				{
					held: rowLock('bank_transactions', written.id),
					wanted: [`SELECT pg_advisory_xact_lock(hashtext('${recompute}:' || $1))`, owner.id],
				},
				() => service.refresh(owner.id, {kind: 'failed-sync-write'}),
			);

			expect(await labels(exchangeDebit, exchangeCredit, transferDebit, transferCredit)).toEqual([
				exchangeLeg,
				exchangeLeg,
				ownTransferLeg(transferCredit),
				ownTransferLeg(transferDebit),
			]);
		},
	);

	it('after a sync write whose rows cannot be queued, queues every former exchange leg, written ones included, and the logos', async () => {
		const {owner, current, usd} = await createUnrefreshedOwner();
		const [exchangeDebit, exchangeCredit] = await createExchange(current, usd);
		await fixtures.transactions.update(exchangeDebit.id, {counterpartyName: 'Example Exchange Desk'});
		await service.refresh(owner.id, {kind: 'failed-sync-write'});
		expect(await labels(exchangeDebit, exchangeCredit)).toEqual([exchangeLeg, exchangeLeg]);
		await fixtures.transactions.update(exchangeCredit.id, {description: 'Corrected provider description'});
		const writtenPurchase = await createPurchase(current, 'Example Shop', '2026-01-17');
		failRedisWrites((written) => written.includes(CATEGORIZE_BANK_TRANSACTIONS_JOB), {times: 1});

		await service.refresh(owner.id, {
			kind: 'sync-write',
			writtenIds: [exchangeCredit.id, writtenPurchase.id],
			formerCounterpartIds: [],
		});

		expect(await labels(exchangeDebit, exchangeCredit)).toEqual([unlabelled, unlabelled]);
		expect(await queuedForCategorization()).toEqual(sortedIds(exchangeDebit, exchangeCredit));
		expect(await ownerMerchants(owner)).toContainEqual({key: 'example shop', queued: true});
	});

	it.each([
		{
			change: 'a sync write',
			refreshed: (writtenIds: string[]) => ({kind: 'sync-write', writtenIds, formerCounterpartIds: []}) as const,
			failing: 'currency-exchange:',
			queuesWritten: true,
		},
		{
			change: 'converted amounts',
			refreshed: () =>
				({kind: 'converted-amounts', amountsConverted: true, reportingCurrencyChanged: false}) as const,
			failing: 'currency-exchange:',
			queuesWritten: false,
		},
		{
			change: 'a sync write',
			refreshed: (writtenIds: string[]) => ({kind: 'sync-write', writtenIds, formerCounterpartIds: []}) as const,
			failing: 'own-transfer:',
			queuesWritten: true,
		},
	])(
		'after $change whose $failing recompute fails, labels own transfers over the whole history and queues the written rows',
		async ({refreshed, failing, queuesWritten}) => {
			const {owner, current, savings} = await createUnrefreshedOwner();
			const [untouchedDebit, untouchedCredit] = await createSavingsTransfer(
				current,
				savings,
				'55.00',
				'2026-01-16',
			);
			const writtenPurchase = await createPurchase(current, 'Example Shop', '2026-01-17');
			failNextRecompute(failing, owner);

			await service.refresh(owner.id, refreshed([writtenPurchase.id]));

			expect(await labels(untouchedDebit, untouchedCredit)).toEqual([
				ownTransferLeg(untouchedCredit),
				ownTransferLeg(untouchedDebit),
			]);
			expect(await queuedForCategorization()).toEqual(queuesWritten ? [writtenPurchase.id] : []);
			expect(await ownerMerchants(owner)).toEqual(queuesWritten ? [{key: 'example shop', queued: true}] : []);
		},
	);

	it('daily, per owner labels exchanges, then own transfers over the whole history, folds the history change notes this leaves, and queues the former exchange leg that is not an own transfer', async () => {
		const [first, second] = [await createUnrefreshedOwner(), await createUnrefreshedOwner()];
		const [exchangeDebit, exchangeCredit] = await createExchange(first.current, first.usd);
		const [formerDebit, formerCredit] = await createExchange(second.current, second.usd);
		await service.refresh(second.owner.id, {kind: 'failed-sync-write'});
		await fixtures.transactions.update(formerCredit.id, {description: 'Corrected provider description'});
		const [firstDebit, firstCredit] = await createSavingsTransfer(
			first.current,
			first.savings,
			'25.00',
			'2026-01-12',
		);
		const [secondDebit, secondCredit] = await createSavingsTransfer(
			second.current,
			second.savings,
			'55.00',
			'2026-01-16',
		);

		await runJob({queue: BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE, job: RECOMPUTE_OWN_TRANSFERS_JOB});

		expect(await labels(exchangeDebit, exchangeCredit, firstDebit, firstCredit, secondDebit, secondCredit)).toEqual(
			[
				exchangeLeg,
				exchangeLeg,
				ownTransferLeg(firstCredit),
				ownTransferLeg(firstDebit),
				ownTransferLeg(secondCredit),
				ownTransferLeg(secondDebit),
			],
		);
		expect(await labels(formerDebit, formerCredit)).toEqual([
			{financialEventType: null, ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
			unlabelled,
		]);
		expect([await changeNotes(first.owner), await changeNotes(second.owner)]).toEqual([1, 1]);
		expect(await queuedForCategorization()).toEqual(sortedIds(formerCredit));
	});

	it('daily, goes on to the next owner when one owner’s own transfers cannot be recomputed, whose former exchange leg is still queued', async () => {
		const [failing, next] = [await createUnrefreshedOwner(), await createUnrefreshedOwner()].sort((a, b) =>
			a.owner.id < b.owner.id ? -1 : 1,
		);
		const [, formerCredit] = await createExchange(failing.current, failing.usd);
		await service.refresh(failing.owner.id, {kind: 'failed-sync-write'});
		await fixtures.transactions.update(formerCredit.id, {description: 'Corrected provider description'});
		const failedLegs = await createSavingsTransfer(failing.current, failing.savings, '25.00', '2026-01-12');
		const [nextDebit, nextCredit] = await createSavingsTransfer(next.current, next.savings, '55.00', '2026-01-16');
		failNextRecompute('own-transfer:', failing.owner);

		await runJob({queue: BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE, job: RECOMPUTE_OWN_TRANSFERS_JOB});

		expect(await labels(...failedLegs)).toEqual([unlabelled, unlabelled]);
		expect(await queuedForCategorization()).toContain(formerCredit.id);
		expect(await labels(nextDebit, nextCredit)).toEqual([ownTransferLeg(nextCredit), ownTransferLeg(nextDebit)]);
	});
});
