import {INestApplication} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import {DataSource, DeepPartial} from 'typeorm';

import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankingConnectionLockService} from '@modules/banking/services/banking-connection-lock.service';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {expectValidationMessage} from '../../utils/auth-utils';
import {createBankingOwner} from '../../utils/banking-utils';
import {refusal} from '../../utils/refusal';
import {lockWaits, waitFor} from '../../utils/wait-utils';

const EXAMPLE_CAFE = {description: 'Example Cafe', counterpartyName: 'Example Cafe'};
const EXAMPLE_BAKERY = {description: 'Example Bakery', counterpartyName: 'Example Bakery'};
const EXAMPLE_SHOP = {description: 'Example Shop', counterpartyName: 'Example Shop'};

const PREVIEW_PATH = '/bank-transactions/bulk-category/preview';
const UPDATE_PATH = '/bank-transactions/bulk-category';

function categorizedRow(bookingDate: string, amount: string, overrides: DeepPartial<BankTransaction> = {}) {
	return bookedRow(bookingDate, amount, {categoryInputHash: `hash-${randomUUID()}`, ...overrides});
}

function pickCategory({category, categorySource, categoryStatus, categoryUpdatedAt}: BankTransaction) {
	return {category, categorySource, categoryStatus, categoryUpdatedAt};
}

describe('Bulk category', () => {
	let app: INestApplication<Server>;
	let fixtures: BankingFixtures;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
	});

	async function seed() {
		const owner = await createBankingOwner(app, {baseCurrency: null});
		const other = await createBankingOwner(app, {baseCurrency: null});
		const create = (account: typeof owner.bankAccount, overrides: DeepPartial<BankTransaction>) =>
			fixtures.createTransaction(account, overrides);
		const rows = {
			cafeA: await create(owner.bankAccount, categorizedRow('2026-09-10', '-3.00', EXAMPLE_CAFE)),
			cafeB: await create(owner.bankAccount, categorizedRow('2026-09-08', '-4.00', EXAMPLE_CAFE)),
			cafeOther: await create(owner.bankAccount, categorizedRow('2026-09-09', '-5.00', EXAMPLE_CAFE)),
			cafeSame: await create(
				owner.bankAccount,
				categorizedRow('2026-09-07', '-6.00', {...EXAMPLE_CAFE, category: 'EATING_OUT'}),
			),
			bakery: await create(owner.bankAccount, categorizedRow('2026-09-06', '-7.00', EXAMPLE_BAKERY)),
			bakeryChoice: await create(
				owner.bankAccount,
				categorizedRow('2026-09-05', '-8.00', {
					...EXAMPLE_BAKERY,
					category: 'EATING_OUT',
					categorySource: 'MANUAL',
				}),
			),
			bakeryOther: await create(
				owner.bankAccount,
				categorizedRow('2026-09-11', '-9.00', {
					...EXAMPLE_BAKERY,
					category: 'TRAVEL',
					categorySource: 'HISTORY',
				}),
			),
			shop: await create(owner.bankAccount, categorizedRow('2026-09-04', '-10.00', EXAMPLE_SHOP)),
			shopChoice: await create(
				owner.bankAccount,
				categorizedRow('2026-09-03', '-11.00', {...EXAMPLE_SHOP, categorySource: 'MANUAL'}),
			),
			shopOther: await create(owner.bankAccount, categorizedRow('2026-09-02', '-12.00', EXAMPLE_SHOP)),
			otherOwnersCafe: await create(other.bankAccount, categorizedRow('2026-09-09', '-13.00', EXAMPLE_CAFE)),
		};
		expect(rows.otherOwnersCafe.merchantKey).toBe(rows.cafeA.merchantKey);
		const selection = [rows.cafeA.id, rows.cafeB.id, rows.bakery.id, rows.shop.id];
		const reload = async (name: keyof typeof rows) => fixtures.transactions.findOneByOrFail({id: rows[name].id});
		const snapshot = async () =>
			Object.fromEntries(
				await Promise.all(
					(Object.keys(rows) as (keyof typeof rows)[]).map(
						async (name) => [name, pickCategory(await reload(name))] as const,
					),
				),
			);
		return {
			owner: owner.owner,
			bankAccount: owner.bankAccount,
			agent: owner.agent,
			otherAgent: other.agent,
			rows,
			selection,
			reload,
			snapshot,
		};
	}

	it('previews the other rows from the selected payees that changing all would move, without saving anything', async () => {
		const {agent, rows, selection, snapshot} = await seed();
		const before = await snapshot();

		const response = await agent
			.post(PREVIEW_PATH)
			.send({transactionIds: selection, category: 'EATING_OUT'})
			.expect(200);

		expect(response.body).toEqual({
			selected: 4,
			total: 2,
			transactions: [
				{
					id: rows.bakeryOther.id,
					transactionDate: null,
					bookingDate: '2026-09-11',
					displayDescription: 'Example Bakery',
					amount: '-9.00000000',
					currency: 'EUR',
					category: 'TRAVEL',
					categoryStatus: 'COMPLETED',
					categorySource: 'HISTORY',
					leftOutOfTotals: false,
					action: 'APPLY',
					appliedCategory: 'EATING_OUT',
				},
				expect.objectContaining({id: rows.cafeOther.id, action: 'APPLY', appliedCategory: 'EATING_OUT'}),
			],
		});
		expect(await snapshot()).toEqual(before);
	});

	it('changes just the selected rows, and remembers them as the owner’s choices', async () => {
		const {agent, rows, selection, reload, snapshot} = await seed();
		const before = await snapshot();

		const response = await agent
			.patch(UPDATE_PATH)
			.send({transactionIds: selection, category: 'EATING_OUT', scope: 'SELECTED'})
			.expect(200);

		expect(response.body).toEqual({updated: 4, undoId: expect.any(String)});
		const inputHashes = new Map<string, string | null>();
		for (const name of ['cafeA', 'cafeB', 'bakery', 'shop'] as const) {
			const row = await reload(name);
			inputHashes.set(name, row.categoryInputHash);
			expect({name, ...row}).toMatchObject({
				name,
				category: 'EATING_OUT',
				categorySource: 'MANUAL',
				categoryStatus: 'COMPLETED',
				categoryProvider: null,
			});
			expect(row.categoryAppliedInputHash).toBe(row.categoryInputHash);
		}
		expect(inputHashes.get('cafeA')).toMatch(/^[\da-f]{64}$/);
		expect(inputHashes.get('cafeB')).toBe(inputHashes.get('cafeA'));
		expect(new Set(inputHashes.values()).size).toBe(3);
		const after = await snapshot();
		for (const name of ['cafeOther', 'cafeSame', 'bakeryOther', 'shopOther', 'otherOwnersCafe'] as const) {
			expect({name, ...after[name]}).toEqual({name, ...before[name]});
		}
		const impact = await agent
			.get(`/bank-transactions/${rows.cafeOther.id}/category-impact?category=SHOPPING`)
			.expect(200);
		expect(impact.body).toMatchObject({action: null, total: 0});
	});

	it('changes all rows from the selected payees that the preview lists, in one write under the sync lease of each bank', async () => {
		const {owner, agent, rows, selection, reload, snapshot} = await seed();
		const savingsConnection = await fixtures.createConnection(owner);
		await fixtures.transactions.update(rows.cafeOther.id, {
			bankAccountId: (await fixtures.createBankAccount(savingsConnection)).id,
		});
		const before = await snapshot();
		const dataSource = app.get(DataSource);
		const leases = app.get(BankingConnectionLockService);
		const heldSavingsLease = await leases.acquire(savingsConnection.id);
		const acquire = leases.acquire.bind(leases);
		let savingsLeaseRequested!: () => void;
		const savingsLeaseAsked = new Promise<'waits'>((resolve) => (savingsLeaseRequested = () => resolve('waits')));
		const acquireSpy = jest.spyOn(leases, 'acquire').mockImplementation(async (connectionId, options) => {
			if (connectionId === savingsConnection.id) savingsLeaseRequested();
			return acquire(connectionId, options);
		});
		const followUpLock = dataSource.createQueryRunner();
		try {
			await followUpLock.startTransaction();
			await followUpLock.query(`SELECT 1 FROM "bank_transactions" WHERE "id" = $1 FOR UPDATE`, [
				rows.cafeOther.id,
			]);
			const update = agent
				.patch(UPDATE_PATH)
				.send({transactionIds: selection, category: 'EATING_OUT', scope: 'ALL'})
				.then((response) => response);
			const answered = update.then(() => 'answers');
			const blocksOnFollowUpRow = waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 1,
			).then(() => 'blocks');
			await expect(Promise.race([savingsLeaseAsked, blocksOnFollowUpRow, answered])).resolves.toBe('waits');
			expect(await snapshot()).toEqual(before);
			heldSavingsLease.stop();
			await heldSavingsLease.release();
			await expect(Promise.race([blocksOnFollowUpRow, answered])).resolves.toBe('blocks');
			expect(await leases.isHeld(savingsConnection.id)).toBe(true);
			await followUpLock.commitTransaction();

			const response = await update;
			expect(response.status).toBe(200);
			expect(response.body).toEqual({updated: 6, undoId: expect.any(String)});
		} finally {
			if (followUpLock.isTransactionActive) await followUpLock.rollbackTransaction();
			await followUpLock.release();
			heldSavingsLease.stop();
			await heldSavingsLease.release();
			acquireSpy.mockRestore();
		}
		for (const name of ['cafeA', 'cafeB', 'bakery', 'shop'] as const) {
			expect({name, ...(await reload(name))}).toMatchObject({
				name,
				category: 'EATING_OUT',
				categorySource: 'MANUAL',
			});
		}
		for (const name of ['cafeOther', 'bakeryOther'] as const) {
			const row = await reload(name);
			expect({name, ...row}).toMatchObject({
				name,
				category: 'EATING_OUT',
				categorySource: 'HISTORY',
				categoryStatus: 'COMPLETED',
			});
			expect(row.categoryAppliedInputHash).toBe(row.categoryInputHash);
		}
		const after = await snapshot();
		for (const name of ['cafeSame', 'bakeryChoice', 'shopChoice', 'shopOther', 'otherOwnersCafe'] as const) {
			expect({name, ...after[name]}).toEqual({name, ...before[name]});
		}
	});

	it('changes every row of the owner’s that the filter matches, and the rows its preview lists', async () => {
		const {bankAccount, agent, rows, reload, snapshot} = await seed();
		const before = await snapshot();
		const filter = {search: 'Example Cafe', date: {from: '2026-09-08'}};

		const preview = await agent.post(PREVIEW_PATH).send({filter, category: 'SHOPPING'}).expect(200);

		expect(preview.body).toEqual({
			selected: 3,
			total: 1,
			transactions: [
				expect.objectContaining({id: rows.cafeSame.id, action: 'APPLY', appliedCategory: 'SHOPPING'}),
			],
		});
		expect(await snapshot()).toEqual(before);

		const response = await agent.patch(UPDATE_PATH).send({filter, category: 'SHOPPING', scope: 'ALL'}).expect(200);

		expect(response.body).toEqual({updated: 4, undoId: expect.any(String)});
		for (const name of ['cafeA', 'cafeB', 'cafeOther'] as const) {
			expect({name, ...(await reload(name))}).toMatchObject({
				name,
				category: 'SHOPPING',
				categorySource: 'MANUAL',
			});
		}
		expect(await reload('cafeSame')).toMatchObject({category: 'SHOPPING', categorySource: 'HISTORY'});
		const after = await snapshot();
		for (const name of [
			'bakery',
			'bakeryChoice',
			'bakeryOther',
			'shop',
			'shopChoice',
			'shopOther',
			'otherOwnersCafe',
		] as const) {
			expect({name, ...after[name]}).toEqual({name, ...before[name]});
		}

		const gym = await fixtures.createTransactions(
			bankAccount,
			['05', '06', '07', '08'].map((month) =>
				categorizedRow(`2026-${month}-12`, '-20.00', {
					description: 'Example Gym',
					counterpartyName: 'Example Gym',
					category: 'SERVICES',
				}),
			),
		);
		const {body: series} = await agent
			.get(`/bank-transactions/${gym[0].id}/recurring`)
			.query({asOf: '2026-08-20'})
			.expect(200);

		const seriesChange = await agent
			.patch(UPDATE_PATH)
			.send({filter: {recurringSeriesKey: series.key}, category: 'HEALTH', scope: 'SELECTED'})
			.expect(200);

		expect(seriesChange.body).toEqual({updated: 4, undoId: expect.any(String)});
		for (const {id} of gym) {
			expect(await fixtures.transactions.findOneByOrFail({id})).toMatchObject({
				category: 'HEALTH',
				categorySource: 'MANUAL',
			});
		}
		expect(await snapshot()).toEqual(after);
	});

	it('refuses a selection holding another owner’s transaction or an unknown id, and writes nothing', async () => {
		const {agent, otherAgent, rows, selection, snapshot} = await seed();
		const before = await snapshot();

		for (const transactionIds of [
			[...selection, rows.otherOwnersCafe.id],
			[...selection, randomUUID()],
		]) {
			await agent
				.post(PREVIEW_PATH)
				.send({transactionIds, category: 'EATING_OUT'})
				.expect(404, refusal(404, 'transaction_not_found'));
			for (const scope of ['SELECTED', 'ALL']) {
				await agent
					.patch(UPDATE_PATH)
					.send({transactionIds, category: 'EATING_OUT', scope})
					.expect(404, refusal(404, 'transaction_not_found'));
			}
		}
		await otherAgent
			.patch(UPDATE_PATH)
			.send({transactionIds: selection, category: 'EATING_OUT', scope: 'ALL'})
			.expect(404, refusal(404, 'transaction_not_found'));
		const filter = {search: 'Example Bakery', date: {to: '2026-09-01'}};
		await agent
			.post(PREVIEW_PATH)
			.send({filter, category: 'EATING_OUT'})
			.expect(404, refusal(404, 'transaction_not_found'));
		await agent
			.patch(UPDATE_PATH)
			.send({filter, category: 'EATING_OUT', scope: 'ALL'})
			.expect(404, refusal(404, 'transaction_not_found'));

		expect(await snapshot()).toEqual(before);
	});

	it.each([
		[
			'a top-level field',
			{search: 'Example Cafe', date: {from: '2026-09-08'}, categories: null, uncategorized: null},
		],
		['a date bound', {search: 'Example Cafe', date: {from: '2026-09-08', to: null}}],
		['an amount bound', {search: 'Example Cafe', date: {from: '2026-09-08'}, amount: {min: null}}],
	])('reads a null in %s of the filter as absent', async (_, filter) => {
		const {agent} = await seed();
		const preview = await agent.post(PREVIEW_PATH).send({filter, category: 'SHOPPING'}).expect(200);
		expect(preview.body).toMatchObject({selected: 3, total: 1});
	});

	it.each([
		['an empty selection', {transactionIds: [], category: 'EATING_OUT', scope: 'ALL'}, /transactionIds/],
		[
			'ids that are not ids',
			{transactionIds: ['not-a-uuid'], category: 'EATING_OUT', scope: 'ALL'},
			/transactionIds/,
		],
		['an unknown category', {transactionIds: [randomUUID()], category: 'NOT_A_CATEGORY', scope: 'ALL'}, /category/],
		['an unknown scope', {transactionIds: [randomUUID()], category: 'EATING_OUT', scope: 'SOME'}, /scope/],
		['no selection', {category: 'EATING_OUT', scope: 'ALL'}, /transactionIds or filter/],
		[
			'both ids and a filter',
			{transactionIds: [randomUUID()], filter: {}, category: 'EATING_OUT', scope: 'ALL'},
			/transactionIds or filter/,
		],
		[
			'a filter the list refuses',
			{filter: {categories: ['NOT_A_CATEGORY']}, category: 'EATING_OUT', scope: 'ALL'},
			/categories/,
		],
	])('rejects %s', async (_, body, message) => {
		const {agent} = await seed();
		expectValidationMessage(await agent.patch(UPDATE_PATH).send(body).expect(400), message);
	});
});
